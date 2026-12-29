import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { normalizePickupAuthorization as normalize, savePickupAuthorization } from '../src/services/pickupAuthorization.js';
import pool from '../src/config/database.js';
import { ensureStorePickupForPaidOrder, consumeStorePickupQr } from '../src/services/pickup.service.js';

const example = {kind:'THIRD_PARTY', full_name:'Persona Demo', rut:'12345678-5', phone:'+56 9 1234 5678'};

test('Retiro inmediato, personal, por tercero o transportista', () => {
  assert.equal(normalize(null), null);
  assert.deepEqual(normalize({...example,kind:'SELF'}), {kind:'SELF'});
  for (const kind of ['CARRIER','THIRD_PARTY']) {
    const result = normalize({...example,kind});
    assert.equal(result.kind,kind);
    assert.equal(result.phone,'+56912345678');
    assert.ok(result.rut);
  }
  for (const field of ['kind','full_name','rut','phone','email']) {
    assert.throws(() => normalize({...example,[field]:'!'}));
  }
});

test('Consultar no consume el QR y la entrega exige ambas verificaciones una sola vez', {
  skip: process.env.TEST_LOCAL_PICKUP !== '1' || !['localhost','127.0.0.1'].includes(pool.options.host)
}, async t => {
  const db = await pool.connect();
  t.after(() => db.release(true));
  for (const table of ['orders','shipping_methods','store_pickups','payments','order_pickup_authorizations','store_pickup_scan_logs']) {
    await db.query(`CREATE TEMP TABLE ${table} AS SELECT * FROM public.${table} WITH NO DATA`);
  }
  await db.query('SET search_path = pg_temp');
  t.mock.method(pool,'connect',async () => ({query:db.query.bind(db),release(){}}));
  const order = randomUUID();
  await db.query("INSERT INTO shipping_methods(code,method_type,is_active) VALUES('STORE_PICKUP','PICKUP',TRUE)");
  await db.query("INSERT INTO orders(id,order_number,status,payment_status,fulfillment_status,customer_name) VALUES($1,'DEMO','CONFIRMED','PAID','PENDING','Cliente')",[order]);
  await db.query("INSERT INTO payments(id,order_id,status) VALUES($1,$2,'PAID')",[randomUUID(),order]);
  await savePickupAuthorization(db,order,normalize(example));
  await db.query("UPDATE shipping_methods SET id = $1",[randomUUID()]);
  const { pickup } = await ensureStorePickupForPaidOrder(db,order);
  assert.equal(pickup.status,'PENDING');
  const token = pickup.qr.value;
  const scan = options => consumeStorePickupQr({token,scannerRole:'VENDEDOR',scannedBy:randomUUID(),...options});
  await assert.rejects(scan({preview:true}),{code:'PICKUP_ORDER_NOT_READY'});
  await db.query("UPDATE orders SET fulfillment_status='READY_FOR_PICKUP',status='PROCESSING'");
  await db.query("UPDATE store_pickups SET status='ACTIVE'");
  const preview = await scan({preview:true});
  assert.equal(preview.consumed,false);
  assert.equal(preview.recipient.full_name,example.full_name);
  const verification = {pickup_id:preview.pickup_id,identity:true,delivery:true};
  for (const change of [{identity:false},{delivery:false},{pickup_id:randomUUID()}]) {
    await assert.rejects(scan({verification:{...verification,...change}}),{code:'PICKUP_VERIFICATION_REQUIRED'});
  }
  await scan({verification});
  assert.ok((await db.query('SELECT verified_at FROM order_pickup_authorizations')).rows[0].verified_at);
  assert.equal((await db.query('SELECT fulfillment_status FROM orders')).rows[0].fulfillment_status,'DELIVERED');
  await assert.rejects(scan({verification}),{code:'PICKUP_ALREADY_USED'});
});
