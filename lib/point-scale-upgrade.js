'use strict';

const {migratePointScale} = require('./point-scale-migration');
const CUTOFF = '2026-12-14';
const VERSION = 'daily-points-15:' + CUTOFF;

// Lock the live document just like a schedule edit. Never import a preview
// snapshot, replay cancellations, or rewrite audit/notification history.
async function upgradePointScale(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT revision FROM app_state WHERE id = 1 FOR UPDATE');
    if (!locked.rows.length) throw Error('Missing schedule state');
    const previous = await client.query(
      'SELECT revision, summary FROM app_point_migrations WHERE version = $1', [VERSION]);
    if (previous.rows.length) {
      await client.query('COMMIT');
      return previous.rows[0];
    }
    const {rows:[{data}]} = await client.query('SELECT data FROM app_state WHERE id = 1');
    const {state, changed, summary, issues} = migratePointScale(data, CUTOFF);
    if (issues.length) throw Error('Point migration aborted: ' + issues.length + ' invalid items; ' + issues[0].reason);
    let revision = locked.rows[0].revision;
    if (changed) {
      const update = await client.query(
        `UPDATE app_state SET data=$1::jsonb, revision=revision+1, updated_at=NOW()
           WHERE id=1 AND revision=$2 RETURNING revision`, [JSON.stringify(state), revision]);
      if (!update.rows.length) throw Error('Schedule changed during migration');
      revision = update.rows[0].revision;
    }
    await client.query(
      'INSERT INTO app_point_migrations(version, revision, summary) VALUES ($1,$2,$3::jsonb)',
      [VERSION, revision, JSON.stringify(summary)]);
    await client.query('COMMIT');
    return {revision, summary};
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {CUTOFF, upgradePointScale};
