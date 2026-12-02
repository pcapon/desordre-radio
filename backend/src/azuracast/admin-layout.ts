/**
 * Strapi admin UX for show scheduling, applied from code so it is versioned
 * instead of clicked together in "Configure the view":
 * - the `global::airing-calendar` custom field (input in
 *   src/admin/components/AiringCalendarInput.tsx),
 * - labels, hints and layout of the show's schedule and AzuraCast fields.
 * The content-manager stores this configuration in the DB; `applyAdminLayout`
 * overwrites only the keys below at every boot.
 */
import type { Core } from '@strapi/strapi';

export function registerScheduleFields(strapi: Core.Strapi) {
  // A show's air dates, see src/azuracast/schedule.ts (`Calendar`).
  strapi.customFields.register([{ name: 'airing-calendar', type: 'json', inputSize: { default: 12, isResizable: false } }]);
}

type Meta = { label: string; description?: string; editable?: boolean };
type Row = Array<[name: string, size: number]>;
type Config = { metadatas: Record<string, Meta>; layout: Array<Row> };

const SHOW: Config = {
  metadatas: {
    schedule: {
      label: 'Air dates',
      description: 'Times are in the station time zone; an end before the start ends the next day. Pushed to AzuraCast on save.',
    },
    azuracastPlaylistId: {
      label: 'AzuraCast playlist ID',
      description: 'Empty = a playlist is created on save. Paste an existing ID to link that playlist.',
    },
    azuracastPlaylist: { label: 'AzuraCast playlist name', description: 'Always the show title', editable: false },
  },
  // Content first, then scheduling, then the AzuraCast link. Fields not listed
  // here (added later to the schema) are appended by `applyAdminLayout`.
  layout: [
    [['title', 6], ['slug', 6]],
    [['description', 6], ['host', 6]],
    [['cover', 6], ['episodes', 6]],
    [['schedule', 12]],
    [['azuracastPlaylistId', 6], ['azuracastPlaylist', 6]],
  ],
};
/** Computed fields kept out of the show's edit form. */
const SHOW_HIDDEN = ['airings'];

function withMetadatas(config: any, metas: Record<string, Meta>) {
  const metadatas = { ...config.metadatas };
  for (const [name, meta] of Object.entries(metas)) {
    if (!metadatas[name]) continue;
    metadatas[name] = { ...metadatas[name], edit: { ...metadatas[name].edit, ...meta } };
  }
  return metadatas;
}

export async function applyAdminLayout(strapi: Core.Strapi) {
  const cm = strapi.plugin('content-manager');

  const contentTypes = cm.service('content-types');
  const show = contentTypes.findContentType('api::show.show');
  if (!show) return;
  const current = await contentTypes.findConfiguration(show);
  const listed = new Set(SHOW.layout.flat().map(([name]) => name));
  const extra = (current.layouts.edit as Array<Array<{ name: string; size: number }>>)
    .flat()
    .filter((f) => !listed.has(f.name) && !SHOW_HIDDEN.includes(f.name))
    .map((f) => [{ name: f.name, size: f.size }]);
  const known = (name: string) => name in show.attributes;
  await contentTypes.updateConfiguration(show, {
    settings: current.settings,
    metadatas: withMetadatas(current, SHOW.metadatas),
    layouts: {
      ...current.layouts,
      edit: [
        ...SHOW.layout
          .map((row) => row.filter(([name]) => known(name)).map(([name, size]) => ({ name, size })))
          .filter((row) => row.length > 0),
        ...extra,
      ],
    },
  });
}
