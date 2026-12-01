/*
 * Break / lunch scheduling logic.
 * All times are minutes after midnight (e.g. 14:30 -> 870). Everything is in 15-minute units.
 *
 * Rules:
 *   - Under 6h ............ 1 break (15m), in the middle
 *   - 6h to 7h ............ 2 breaks
 *   - Over 7h ............. break, lunch, break
 *   - Over 8h30 ........... lunch is 1 hour instead of 30 minutes
 *   - Over 10h ............ enough breaks that nobody works more than 2h straight;
 *                           one of those stops is the lunch (never both at once)
 *   - Work time between events is split as evenly as 15-minute steps allow;
 *     when it can't be perfectly even, the earlier stretches get the extra 15 minutes.
 *
 * Exceptions:
 *   - Gas Mid: always 11:00-7:30, break 1:00, lunch 3:00, break 5:45.
 *   - SCO: first break is exactly 2 hours after the shift starts.
 *   - SCO ending at 11:00, 11:15 or 11:30 PM: last break is at 8:45 PM.
 *     Anything between those fixed breaks is spread evenly.
 */
(function (root) {
  var STEP = 15;
  var BREAK = 15;
  var LUNCH = 30;
  var LONG_LUNCH = 60;
  var MAX_STRETCH = 120;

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
  var SCO_LATE_BREAK = 20 * 60 + 45; // 8:45 PM
  var SCO_FIRST_AFTER = 120;

  function roundTo15(min) {
    return Math.round(min / STEP) * STEP;
  }

  function lenOf(type, lunchLen) {
    return type === 'lunch' ? lunchLen : BREAK;
  }

  // Place events evenly between start and end. Work before event i = ceil(i * W / k) units.
  function distribute(start, end, types, lunchLen) {
    var lens = types.map(function (t) { return lenOf(t, lunchLen); });
    var used = lens.reduce(function (a, b) { return a + b; }, 0);
    var work = (end - start - used) / STEP;
    var k = types.length + 1;
    if (work < 0) return null;
    var out = [];
    var spent = 0;
    for (var i = 1; i <= types.length; i++) {
      var workBefore = Math.ceil((i * work) / k - 1e-9);
      out.push({ type: types[i - 1], start: start + workBefore * STEP + spent, length: lens[i - 1] });
      spent += lens[i - 1];
    }
    return out;
  }

  function withLunchAt(n, idx) {
    var t = [];
    for (var i = 0; i < n; i++) t.push(i === idx ? 'lunch' : 'break');
    return t;
  }

  // Pick the lunch slot whose lunch lands closest to the middle of the shift.
  function bestLunchSlot(start, end, n, lunchLen) {
    var mid = (start + end) / 2, best = null;
    for (var idx = 1; idx <= n - 2; idx++) {
      var types = withLunchAt(n, idx);
      var ev = distribute(start, end, types, lunchLen);
      if (!ev) continue;
      var diff = Math.abs(ev[idx].start + lunchLen / 2 - mid);
      if (!best || diff < best.diff) best = { types: types, diff: diff };
    }
    return best ? best.types : withLunchAt(n, 1);
  }

  function eventTypesFor(start, end, lunchLen) {
    var length = end - start;
    if (length < 6 * 60) return ['break'];
    if (length <= 7 * 60) return ['break', 'break'];
    if (length <= 10 * 60) return ['break', 'lunch', 'break'];
    // Over 10h: fewest stops so no work stretch exceeds 2 hours.
    for (var n = 3; n < 20; n++) {
      var workUnits = (length - lunchLen - BREAK * (n - 1)) / STEP;
      if (Math.ceil(workUnits / (n + 1)) * STEP <= MAX_STRETCH) return bestLunchSlot(start, end, n, lunchLen);
    }
    return ['break', 'lunch', 'break'];
  }

  // Lay out events with some of them pinned to fixed times; the rest spread evenly between pins.
  function layout(start, end, types, lunchLen, pins) {
    var out = [], prevTime = start, prevIdx = -1;
    var sorted = pins.slice().sort(function (a, b) { return a.index - b.index; });
    for (var p = 0; p < sorted.length; p++) {
      var pin = sorted[p];
      var free = distribute(prevTime, pin.time, types.slice(prevIdx + 1, pin.index), lunchLen);
      if (!free) return null;
      out = out.concat(free);
      out.push({ type: types[pin.index], start: pin.time, length: lenOf(types[pin.index], lunchLen) });
      prevTime = pin.time + lenOf(types[pin.index], lunchLen);
      prevIdx = pin.index;
    }
    var rest = distribute(prevTime, end, types.slice(prevIdx + 1), lunchLen);
    if (!rest) return null;
    return out.concat(rest);
  }

  function compute(startIn, endIn, mode) {
    var start = roundTo15(startIn);
    var end = roundTo15(endIn);
    if (end <= start) end += 24 * 60; // overnight shift
    var length = end - start;

    if (mode === 'gas') {
      return { start: GAS_MID.start, end: GAS_MID.end, length: GAS_MID.end - GAS_MID.start,
        events: GAS_MID.events.slice(), notes: ['Gas Mid schedule'] };
    }

    var lunchLen = length > 8 * 60 + 30 ? LONG_LUNCH : LUNCH;
    var types = eventTypesFor(start, end, lunchLen);
    var n = types.length;
    var events = null;
    var notes = [];

    if (mode === 'sco') {
      var lateRule = SCO_ENDS.indexOf(end) !== -1 && start < SCO_LATE_BREAK;
      var pins = [];
      if (lateRule) pins.push({ index: n - 1, time: SCO_LATE_BREAK, note: 'SCO: break at 8:45' });
      if (n >= 2 || !lateRule) pins.push({ index: 0, time: start + SCO_FIRST_AFTER, note: 'SCO: first break 2h in' });

      events = layout(start, end, types, lunchLen, pins);
      if (!events && pins.length > 1) {
        // Both pins don't fit together; keep the 8:45 rule.
        pins = pins.slice(0, 1);
        events = layout(start, end, types, lunchLen, pins);
      }
      if (events) {
        notes = pins.slice().sort(function (a, b) { return a.index - b.index; })
          .map(function (p) { return p.note; });
      }
    }

    if (!events) events = distribute(start, end, types, lunchLen) || [];
    return { start: start, end: end, length: length, events: events, notes: notes };
  }

  // Lunch length (minutes) for a shift of the given total length.
  function lunchFor(length) {
    if (length <= 7 * 60) return 0;
    return length > 8 * 60 + 30 ? LONG_LUNCH : LUNCH;
  }

  // Shortest total shift length whose work time (excluding lunch) equals `work`.
  function totalForWork(work) {
    for (var t = work; t <= work + LONG_LUNCH; t += STEP) {
      if (t - lunchFor(t) === work) return t;
    }
    return work + LONG_LUNCH;
  }

  var api = { compute: compute, roundTo15: roundTo15, lunchFor: lunchFor, totalForWork: totalForWork,
    SCO_ENDS: SCO_ENDS, GAS_MID: GAS_MID };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Schedule = api;
})(this);
