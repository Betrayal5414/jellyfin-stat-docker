import type { SyncJobDto, SyncJobName, SyncRunListResponse, SyncRunRequestResponse, SyncStatusResponse, UpdateSyncJobResponse } from '@contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { SyncRepository } from '../../repositories/sync.repository.js';
import { JOB_NAMES } from '../../services/sync/jobs.js';
import type { JobScheduler, JobStatus } from '../../services/sync/scheduler.js';
import { HttpError } from '../http-error.js';

const iso = (date: Date | null) => (date ? date.toISOString() : null);
const jobNameSchema = z.enum(JOB_NAMES);
const runsQuerySchema = z.object({
  job: jobNameSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const updateSchema = z
  .object({
    enabled: z.boolean().optional(),
    intervalMinutes: z.number().int().positive().optional(),
    dailyHour: z.number().int().min(0).max(23).optional(),
  })
  .strict();

export function toJobDto(job: JobStatus): SyncJobDto {
  return {
    name: job.name as SyncJobName,
    label: job.label,
    enabled: job.enabled,
    schedule: job.schedule,
    intervalMinutes: job.intervalMinutes,
    intervalBounds: job.intervalBounds,
    dailyHour: job.schedule === 'daily' ? job.dailyHour : null,
    lastRunAt: iso(job.lastRunAt),
    nextRunAt: iso(job.nextRunAt),
    lastStatus: job.lastStatus,
    running: job.running,
    queued: job.queued,
  };
}

/** État et lancement des tâches de synchronisation. */
export class SyncController {
  constructor(
    private readonly scheduler: JobScheduler,
    private readonly repository: SyncRepository,
  ) {}

  status = async (_req: Request, res: Response): Promise<void> => {
    const jobs = await this.scheduler.getStatus();
    const body: SyncStatusResponse = { jobs: jobs.map(toJobDto) };
    res.json(body);
  };

  runs = async (req: Request, res: Response): Promise<void> => {
    const query = runsQuerySchema.parse(req.query);
    const runs = await this.repository.listRuns({ limit: query.limit, ...(query.job ? { jobName: query.job } : {}) });
    const body: SyncRunListResponse = {
      items: runs.map((run) => ({
        id: run.id,
        jobName: run.jobName as SyncJobName,
        trigger: run.trigger,
        startedAt: run.startedAt.toISOString(),
        finishedAt: iso(run.finishedAt),
        status: run.status,
        stats: run.stats,
        error: run.error,
      })),
    };
    res.json(body);
  };

  run = (req: Request, res: Response): void => {
    const name = jobNameSchema.parse(req.params['name']);
    const outcome = this.scheduler.request(name, 'manual');
    if (outcome === 'already_queued') {
      throw new HttpError(409, 'CONFLICT', 'Cette tâche est déjà en cours ou en attente.');
    }
    const body: SyncRunRequestResponse = { accepted: true };
    res.status(202).json(body);
  };

  /** Activation, intervalle ou heure quotidienne d'une tâche. */
  update = async (req: Request, res: Response): Promise<void> => {
    const name = jobNameSchema.parse(req.params['name']);
    const parsed = updateSchema.parse(req.body ?? {});
    const patch = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
    const outcome = await this.scheduler.configure(name, patch);
    if (!outcome.ok) {
      if (outcome.reason === 'unknown_job') throw new HttpError(404, 'NOT_FOUND', 'Tâche inconnue.');
      throw new HttpError(400, 'VALIDATION_ERROR', outcome.message);
    }
    const job = (await this.scheduler.getStatus()).find((entry) => entry.name === name);
    if (!job) throw new HttpError(404, 'NOT_FOUND', 'Tâche inconnue.');
    const body: UpdateSyncJobResponse = { job: toJobDto(job) };
    res.json(body);
  };
}
