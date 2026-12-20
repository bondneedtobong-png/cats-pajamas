// Static install contract. Live behavior is verified by the isolated SQL tests.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = path => readFile(new URL('../supabase/' + path, import.meta.url), 'utf8');
const [schema, initial, guestRequests] = await Promise.all([
  read('schema.sql'),
  read('migrations/20261010_booking_occupancy_transaction.sql'),
  read('migrations/20261215_guest_requests.sql'),
]);
const normalize = sql => sql.replace(/\s+/g, ' ').trim();
const functionMarker = 'create or replace function public.sync_reservation_occupancy()';
const triggerMarker = 'create trigger reservations_sync_occupancy';
const triggerEnd = 'on public.reservations for each row execute function public.sync_reservation_occupancy();';
function definition(sql) {
  const start = sql.indexOf(functionMarker);
  const end = sql.indexOf('$$;', start);
  assert.ok(start >= 0 && end > start, 'atomic occupancy function required');
  return normalize(sql.slice(start, end + 3));
}
function attachment(sql) {
  const start = sql.indexOf(triggerMarker);
  const end = sql.indexOf(triggerEnd, start);
  assert.ok(start >= 0 && end > start, 'reservation trigger attachment required');
  return normalize(sql.slice(start, end + triggerEnd.length));
}
// October installs the trigger; December replaces its function on the same trigger.
assert.equal(attachment(schema), attachment(initial), 'fresh and migrated trigger wiring must match');
assert.equal(definition(schema), definition(guestRequests), 'fresh and migrated function must match after guest-request migration');
assert.match(definition(schema), /NEW\.status = 'seated' and NEW\.table_id is not null/);
assert.throws(() => definition(schema.replace(functionMarker, '-- missing function')));
assert.throws(() => attachment(schema.replace(triggerEnd, '-- missing trigger')));
console.log('PASS CR06 static fresh-install/effective-migration function and trigger contract');
