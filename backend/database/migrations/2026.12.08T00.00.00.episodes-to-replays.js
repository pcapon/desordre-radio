'use strict';

/**
 * Episode → Replay (content type renamed, data kept).
 *
 * Runs before Strapi syncs the schema. The Replay type keeps
 * `collectionName: "episodes"`, so its tables (`episodes`, `episodes_cmps`,
 * `episodes_show_lnk`) and their indexes keep their names. Only what derives
 * from the UID / singular name changes:
 * - the show link's columns `episode_id` / `episode_ord` → `replay_id` /
 *   `replay_ord` (without this, the sync would drop them with the links);
 * - the UID stored as data: media links, content-manager view settings,
 *   admin role permissions and public API permissions.
 * No-op on a fresh database or once applied.
 */
const OLD = 'api::episode.episode';
const NEW = 'api::replay.replay';

async function up(knex) {
  const link = 'episodes_show_lnk';
  if (await knex.schema.hasTable(link)) {
    if (await knex.schema.hasColumn(link, 'episode_id')) {
      await knex.schema.alterTable(link, (t) => t.renameColumn('episode_id', 'replay_id'));
    }
    if (await knex.schema.hasColumn(link, 'episode_ord')) {
      await knex.schema.alterTable(link, (t) => t.renameColumn('episode_ord', 'replay_ord'));
    }
  }

  const rename = async (table, column, from, to) => {
    if (await knex.schema.hasTable(table)) await knex(table).where(column, from).update({ [column]: to });
  };
  await rename('files_related_mph', 'related_type', OLD, NEW);
  await rename('admin_permissions', 'subject', OLD, NEW);
  const store = 'strapi_core_store_settings';
  if (await knex.schema.hasTable(store)) {
    await knex(store)
      .where('key', `plugin_content_manager_configuration_content_types::${OLD}`)
      .update({
        key: `plugin_content_manager_configuration_content_types::${NEW}`,
        value: knex.raw('replace(value, ?, ?)', [OLD, NEW]),
      });
  }
  if (await knex.schema.hasTable('up_permissions')) {
    for (const action of ['find', 'findOne', 'create', 'update', 'delete']) {
      await knex('up_permissions').where('action', `${OLD}.${action}`).update({ action: `${NEW}.${action}` });
    }
  }
}

module.exports = { up };
