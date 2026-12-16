const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/../js/multiStepsRsvn.js', 'utf8');
for (const timezone of ['America/Los_Angeles', 'Asia/Kathmandu', 'UTC']) {
  process.env.TZ = timezone;
  const output = {};
  const context = {
    window: { ROOM_PRICES: { deluxe: 250, double: 180, single: 150 } },
    document: { getElementsByClassName: name => name === 'fromToTxt' ? [output] : [] },
    Date,
  };
  vm.runInNewContext(source + `
    const summary = new ReservationCost('Deluxe', '2030-03-09', '2030-03-11');
    summary.displayFromTo();
    if (summary.numNights() !== 2) throw new Error('Wrong number of nights');
  `, context);
  assert.equal(output.textContent, '2030-03-09 to 2030-03-11');
  console.log('PASS: summary calendar dates and nights in ' + timezone);
}
