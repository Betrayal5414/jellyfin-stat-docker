import { describe, expect, it } from 'vitest';
import { JellyfinHttpClient } from '../../../src/integrations/jellyfin/http-client.js';
import { JellyfinClient } from '../../../src/integrations/jellyfin/jellyfin-client.js';
import { fakeFetch, json } from './fake-fetch.js';

/**
 * Réponses modelées sur la spécification OpenAPI de Jellyfin 12.4 (SystemInfo, UserDto,
 * BaseItemDto, SessionInfoDto). Valeurs inventées.
 */
const SERIES_ID = 'c462c1561017391fd5ba1bbac9c6bda1';
const SEASON_ID = '75358199f376c4152bf67294fd26032b';
const EPISODE_ID = '711eb6f8f68083b168f7be321fbc1718';

const responses: Record<string, unknown> = {
  [`/UserItems/${EPISODE_ID}/UserData`]: { PlaybackPositionTicks: 12_000_000_000, Played: false, LastPlayedDate: '2026-11-23T20:45:00.000Z', PlayCount: 1, IsFavorite: false, Key: 'k' },
  '/System/Info': { Id: '9A99873FEDE54D4FBB1D1BD53DAE96E5', ServerName: 'serveur', Version: '12.4.0', ProductName: 'Jellyfin Server', OperatingSystem: '' },
  '/Users': [
    { Id: '29cf89a8-fa7e-4b25-93d4-9a93b8d14e22', Name: 'Admin', PrimaryImageTag: 'tag1', LastLoginDate: '2026-11-22T20:04:43.412Z', LastActivityDate: null, Policy: { IsAdministrator: true, IsDisabled: false, IsHidden: false } },
    { Id: '42817cb1c07d4903a08351aabca368b7', Name: 'Invité', Policy: { IsAdministrator: false, IsDisabled: true, IsHidden: true } },
  ],
  '/Library/MediaFolders': {
    Items: [
      { Id: 'db4c1708cbb5dd1676284a40f2950aba', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies', ImageTags: { Primary: 'c1b1dc9a' } },
      { Id: 'd565273fd114d77bdf349a2896867069', Name: 'Séries', Type: 'CollectionFolder', CollectionType: 'tvshows', ImageTags: {} },
    ],
    TotalRecordCount: 2,
  },
  '/Items': {
    Items: [
      {
        Id: EPISODE_ID, Name: 'Le Piège', Type: 'Episode', ParentId: SEASON_ID, SeriesId: SERIES_ID, SeasonId: SEASON_ID,
        SeriesName: 'Série', SeasonName: 'Saison 1', IndexNumber: 6, ParentIndexNumber: 1, RunTimeTicks: 36_458_880_000,
        ProductionYear: 2024, PremiereDate: '2024-04-10T00:00:00.0000000Z', DateCreated: '2025-12-23T09:52:04.0000000Z',
        CommunityRating: 7.845, Genres: ['Drame'], ImageTags: { Primary: 'p1' }, BackdropImageTags: [],
        ImageBlurHashes: { Primary: { p1: 'WD71s6t700M{' } },
        MediaSources: [{ Path: '/media/serie/s01e06.mkv', Size: 420_470_057, Bitrate: 2_606_096, Container: 'mkv', MediaStreams: [{ Type: 'Video' }] }],
      },
      { Id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', Name: 'Piste', Type: 'Audio' },
      { Id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', Name: 'Film sans date', Type: 'Movie', PremiereDate: '0001-01-01T00:00:00.0000000Z' },
    ],
    TotalRecordCount: 3,
    StartIndex: 0,
  },
  '/System/ActivityLog/Entries': {
    Items: [
      { Id: 501, Name: 'Admin a commencé la lecture', Type: 'VideoPlayback', ItemId: EPISODE_ID, Date: '2026-11-23T20:00:00.0000000Z', UserId: '29cf89a8-fa7e-4b25-93d4-9a93b8d14e22', Severity: 'Information' },
      { Id: 502, Name: "Admin s'est connecté", Type: 'SessionStarted', Date: 'date-invalide', UserId: '29cf89a8fa7e4b2593d49a93b8d14e22' },
    ],
    TotalRecordCount: 2,
  },
  '/Sessions': [
    {
      Id: 'abc123', UserId: '29cf89a8fa7e4b2593d49a93b8d14e22', UserName: 'Admin', Client: 'Jellyfin Android TV',
      DeviceId: 'device-1', DeviceName: 'Salon', ApplicationVersion: '0.19.7', RemoteEndPoint: '192.0.2.1',
      LastActivityDate: '2026-11-23T12:00:00.000Z', LastPausedDate: null, IsActive: true,
      NowPlayingItem: { Id: EPISODE_ID, Name: 'Le Piège', Type: 'Episode', SeriesId: SERIES_ID, SeasonId: SEASON_ID, SeriesName: 'Série', RunTimeTicks: 36_458_880_000 },
      PlayState: { PositionTicks: 12_000_000_000, IsPaused: false, PlayMethod: 'DirectPlay', CanSeek: true },
      TranscodingInfo: null,
    },
    { Id: 'backend', UserId: '00000000000000000000000000000000', Client: 'Jellyfin Stat', DeviceId: 'jellyfin-stat-backend', LastActivityDate: '2026-11-23T12:00:00.000Z' },
  ],
};

function createClient() {
  const fetch = fakeFetch((url) => {
    const path = url.pathname.replace('/jellyfin', '');
    return path in responses ? json(responses[path]) : json({}, 404);
  });
  const http = new JellyfinHttpClient({ url: 'http://jf.test/jellyfin', apiKey: 'cle-api-de-test-0123456789' }, { client: 'c', device: 'd', deviceId: 'i', version: 'v' }, { fetchImpl: fetch.impl });
  return { client: new JellyfinClient(http), calls: fetch.calls };
}

describe('JellyfinClient', () => {
  it('lit les informations du serveur et normalise son identifiant', async () => {
    expect(await createClient().client.getServerInfo()).toEqual({
      serverId: '9a99873fede54d4fbb1d1bd53dae96e5', serverName: 'serveur', version: '12.4.0', productName: 'Jellyfin Server',
    });
  });

  it('convertit les utilisateurs (identifiants avec ou sans tirets, droits)', async () => {
    const [admin, guest] = await createClient().client.getUsers();
    expect(admin).toMatchObject({ id: '29cf89a8fa7e4b2593d49a93b8d14e22', isAdministrator: true, primaryImageTag: 'tag1' });
    expect(admin?.lastLoginAt?.toISOString()).toBe('2026-11-22T20:04:43.412Z');
    expect(admin?.lastActivityAt).toBeNull();
    expect(guest).toMatchObject({ isAdministrator: false, isDisabled: true, isHidden: true, primaryImageTag: null });
  });

  it('convertit les bibliothèques', async () => {
    expect(await createClient().client.getLibraries()).toEqual([
      { id: 'db4c1708cbb5dd1676284a40f2950aba', name: 'Films', collectionType: 'movies', primaryImageTag: 'c1b1dc9a' },
      { id: 'd565273fd114d77bdf349a2896867069', name: 'Séries', collectionType: 'tvshows', primaryImageTag: null },
    ]);
  });

  it('demande les médias page par page et ignore les types hors périmètre (audio)', async () => {
    const { client, calls } = createClient();
    const page = await client.getItems({ libraryId: 'd565273fd114d77bdf349a2896867069', startIndex: 0, limit: 200, minDateLastSaved: new Date('2026-11-01T00:00:00Z') });

    const query = calls[0]?.url.searchParams;
    expect(query?.get('parentId')).toBe('d565273fd114d77bdf349a2896867069');
    expect(query?.get('recursive')).toBe('true');
    expect(query?.get('includeItemTypes')).toBe('Movie,Series,Season,Episode');
    expect(query?.get('fields')).toBe('DateCreated,Genres,MediaSources,ParentId,Path,ProviderIds,SortName');
    expect(query?.get('limit')).toBe('200');
    expect(query?.get('minDateLastSaved')).toBe('2026-11-01T00:00:00.000Z');

    expect(page.totalRecordCount).toBe(3);
    expect(page.items.map((i) => i.type)).toEqual(['Episode', 'Movie']);
    const [episode, movie] = page.items;
    expect(episode).toMatchObject({
      id: EPISODE_ID, seriesId: SERIES_ID, seasonId: SEASON_ID, indexNumber: 6, parentIndexNumber: 1,
      runtimeTicks: 36_458_880_000, communityRating: 7.845, genres: ['Drame'], primaryBlurhash: 'WD71s6t700M{',
      file: { path: '/media/serie/s01e06.mkv', sizeBytes: 420_470_057, bitrate: 2_606_096, container: 'mkv', mediaStreams: [{ Type: 'Video' }] },
    });
    expect(episode?.dateCreated?.toISOString()).toBe('2025-12-23T09:52:04.000Z');
    expect(movie?.premiereDate).toBeNull(); // date « vide » de .NET (0001-01-01) ignorée
    expect(movie?.file).toBeNull();
  });

  it('filtre les médias par type quand c est demandé', async () => {
    const { client, calls } = createClient();
    await client.getItems({ libraryId: 'd565273fd114d77bdf349a2896867069', types: ['Season'], startIndex: 0, limit: 1 });
    expect(calls[0]?.url.searchParams.get('includeItemTypes')).toBe('Season');
  });

  it('lit le journal d activité (dates invalides écartées, identifiants normalisés)', async () => {
    const { client, calls } = createClient();
    const page = await client.getActivityLog({ minDate: new Date('2026-11-23T19:00:00Z'), startIndex: 0, limit: 200 });
    const query = calls[0]?.url.searchParams;
    expect(query?.get('minDate')).toBe('2026-11-23T19:00:00.000Z');
    expect(query?.get('hasUserId')).toBe('true');
    expect(page.totalRecordCount).toBe(2);
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({ id: 501, type: 'VideoPlayback', itemId: EPISODE_ID, userId: '29cf89a8fa7e4b2593d49a93b8d14e22' });
    expect(page.entries[0]?.date.toISOString()).toBe('2026-11-23T20:00:00.000Z');
  });

  it('lit l état de lecture d un média pour un utilisateur (null si Jellyfin ne le connaît pas)', async () => {
    const { client, calls } = createClient();
    expect(await client.getUserItemData('29cf89a8fa7e4b2593d49a93b8d14e22', EPISODE_ID)).toEqual({
      playbackPositionTicks: 12_000_000_000, played: false, lastPlayedDate: new Date('2026-11-23T20:45:00.000Z'),
    });
    expect(calls[0]?.url.pathname).toBe(`/jellyfin/UserItems/${EPISODE_ID}/UserData`);
    expect(calls[0]?.url.searchParams.get('userId')).toBe('29cf89a8fa7e4b2593d49a93b8d14e22');
    expect(await client.getUserItemData('29cf89a8fa7e4b2593d49a93b8d14e22', 'f'.repeat(32))).toBeNull();
  });

  it('convertit les sessions et neutralise l identifiant utilisateur vide', async () => {
    const [playing, backend] = await createClient().client.getSessions();
    expect(playing).toMatchObject({
      id: 'abc123', userId: '29cf89a8fa7e4b2593d49a93b8d14e22', deviceId: 'device-1',
      nowPlaying: { itemId: EPISODE_ID, itemType: 'Episode', seriesId: SERIES_ID, runtimeTicks: 36_458_880_000 },
      playState: { positionTicks: 12_000_000_000, isPaused: false, playMethod: 'DirectPlay' },
    });
    expect((playing?.raw as { PlayState: { CanSeek: boolean } }).PlayState.CanSeek).toBe(true); // données d'origine conservées
    expect(backend).toMatchObject({ userId: null, nowPlaying: null, playState: null, deviceId: 'jellyfin-stat-backend' });
  });
});
