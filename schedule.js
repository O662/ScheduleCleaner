/*
 * Break / lunch scheduling logic.
 * All times are minutes after midnight (e.g. 14:30 -> 870). Everything is in 15-minute units.
 *
 * Rules:
 *   - Under 6h ............ 1 break (15m), in the middle
 *   - 6h to 7h ............ 2 breaks
 *   - Over 7h (7h15+) ..... break, lunch (30m), break
 *   - Work time between events is split as evenly as 15-minute steps allow;
 *     when it can't be perfectly even, the earlier stretches get the extra 15 minutes.
 *
 * Exceptions:
 *   - Gas Mid: always 11:00-7:30, break 1:00, lunch 3:00, break 5:45.
 *   - SCO ending at 11:00, 11:15 or 11:30 PM: last break is at 8:45 PM,
 *     everything before it is spread evenly between the shift start and 8:45.
 */
(function (root) {
  var STEP = 15;
  var BREAK = 15;
  var LUNCH = 30;

  var GAS_MID = {
    start: 11 * 60,
    end: 19 * 60 + 30,
    events: [
      { type: 'break', start: 13 * 60, length: BREAK },
      { type: 'lunch', start: 15 * 60, length: LUNCH },
      { type: 'break', start: 17 * 60 + 45, length: BREAK },
    ],
  };

  var SCO_ENDS = [23 * 60, 23 * 60 + 15, 23 * 60 + 30];
  var SCO_BREAK = 20 * 60 + 45; // 8:45 PM

  function roundTo15(min) {
    return Math.round(min / STEP) * STEP;
  }

  function eventTypesFor(length) {
    if (length < 6 * 60) return ['break'];
    if (length <= 7 * 60) return ['break', 'break'];
    return ['break', 'lunch', 'break'];
  }

  // Place events evenly between start and end. Work before event i = ceil(i * W / k) units.
  function distribute(start, end, types) {
    var lens = types.map(function (t) { return t === 'lunch' ? LUNCH : BREAK; });
    var total = (end - start) / STEP;
    var eventUnits = lens.reduce(function (a, b) { return a + b / STEP; }, 0);
    var work = total - eventUnits;
    var k = types.length + 1;
    if (work < 0) return null;
    var out = [];
    var spent = 0; // event units already placed
    for (var i = 1; i <= types.length; i++) {
      var workBefore = Math.ceil((i * work) / k - 1e-9);
      out.push({ type: types[i - 1], start: start + (workBefore + spent) * STEP, length: lens[i - 1] });
      spent += lens[i - 1] / STEP;
    }
    return out;
  }

  function compute(startIn, endIn, mode) {
    var start = roundTo15(startIn);
    var end = roundTo15(endIn);
    if (end <= start) end += 24 * 60; // overnight shift
    var length = end - start;

    if (mode === 'gas') {
      return { start: GAS_MID.start, end: GAS_MID.end, length: GAS_MID.end - GAS_MID.start,
        events: GAS_MID.events.slice(), note: 'Gas Mid schedule' };
    }

    var types = eventTypesFor(length);
    var events = null;
    var note = '';

    if (mode === 'sco' && SCO_ENDS.indexOf(end) !== -1 && start < SCO_BREAK) {
      var before = types.slice(0, -1);
      var placed = distribute(start, SCO_BREAK, before);
      if (placed) {
        events = placed.concat([{ type: 'break', start: SCO_BREAK, length: BREAK }]);
        note = 'SCO rule: break at 8:45';
      }
    }

    if (!events) events = distribute(start, end, types) || [];
    return { start: start, end: end, length: length, events: events, note: note };
  }

  var api = { compute: compute, roundTo15: roundTo15, SCO_ENDS: SCO_ENDS, GAS_MID: GAS_MID };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Schedule = api;
})(this);
