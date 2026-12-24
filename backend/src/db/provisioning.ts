import { createConnection } from 'mysql2/promise';
import type { AppConfig } from '../config/env.js';

/**
 * Création de la base et de l'utilisateur de l'application, avec un compte administrateur MariaDB
 * (`db:create`, phase 21c). Ne crée **aucune table** : c'est le rôle des migrations.
 * Tout est idempotent : une base ou un utilisateur existant n'est ni supprimé ni modifié (le mot de
 * passe d'un utilisateur existant n'est changé que sur demande explicite).
 */

/** Jeu de caractères et collation des tables (identiques à TABLE_OPTIONS des migrations). */
const CHARSET = 'utf8mb4';
const COLLATION = 'utf8mb4_uca1400_ai_ci';
const SAFE_NAME = /^[A-Za-z0-9_]+$/;

export interface ProvisioningPlan {
  /** Bases à créer (celle de l'application, et en développement celle des tests). */
  databases: string[];
  user: string;
  password: string;
  /** Adresses d'où l'utilisateur peut se connecter (`localhost`, `127.0.0.1`, `%`…). */
  hosts: string[];
  /** Changer le mot de passe d'un utilisateur qui existe déjà. */
  updatePassword: boolean;
}

export interface ProvisioningStep {
  action: string;
  outcome: 'created' | 'existing' | 'updated' | 'granted';
}

export interface AdminAccount {
  host: string;
  port: number;
  user: string;
  password: string;
}

export async function provision(admin: AdminAccount, plan: ProvisioningPlan): Promise<ProvisioningStep[]> {
  for (const name of [...plan.databases, plan.user]) {
    if (!SAFE_NAME.test(name)) throw new Error(`name refused: “${name}” (letters, digits and _ only)`);
  }
  const connection = await createConnection({ host: admin.host, port: admin.port, user: admin.user, password: admin.password, charset: 'utf8mb4' });
  const steps: ProvisioningStep[] = [];
  try {
    for (const database of plan.databases) {
      const [existing] = await connection.query('SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [database]);
      if ((existing as unknown[]).length > 0) {
        steps.push({ action: `database ${database}`, outcome: 'existing' });
      } else {
        // Nom vérifié (SAFE_NAME) : un identifiant ne peut pas être passé en paramètre.
        await connection.query(`CREATE DATABASE \`${database}\` CHARACTER SET ${CHARSET} COLLATE ${COLLATION}`);
        steps.push({ action: `database ${database}`, outcome: 'created' });
      }
    }
    for (const host of plan.hosts) {
      const [existing] = await connection.query('SELECT 1 FROM mysql.user WHERE User = ? AND Host = ?', [plan.user, host]);
      if ((existing as unknown[]).length === 0) {
        await connection.query('CREATE USER ?@? IDENTIFIED BY ?', [plan.user, host, plan.password]);
        steps.push({ action: `user ${plan.user}@${host}`, outcome: 'created' });
      } else if (plan.updatePassword) {
        await connection.query('ALTER USER ?@? IDENTIFIED BY ?', [plan.user, host, plan.password]);
        steps.push({ action: `user ${plan.user}@${host} (password)`, outcome: 'updated' });
      } else {
        steps.push({ action: `user ${plan.user}@${host}`, outcome: 'existing' });
      }
      for (const database of plan.databases) {
        await connection.query(`GRANT ALL PRIVILEGES ON \`${database}\`.* TO ?@?`, [plan.user, host]);
        steps.push({ action: `privileges of ${plan.user}@${host} on ${database}`, outcome: 'granted' });
      }
    }
    await connection.query('FLUSH PRIVILEGES');
  } finally {
    await connection.end();
  }
  return steps;
}

/** Base de test associée à une base de développement (`…_dev` → `…_test`). */
export function testDatabaseOf(config: Pick<AppConfig, 'appEnv' | 'db'>): string | null {
  return config.appEnv === 'development' && config.db.name.endsWith('_dev') ? `${config.db.name.slice(0, -4)}_test` : null;
}
