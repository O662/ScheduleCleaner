(function () {
  // Visible timeline window (minutes after midnight). 5:00 AM -> 12:00 AM.
  var RANGE_START = 5 * 60;
  var RANGE_END = 24 * 60;
  var STEP = 15;
  var MIN_LEN = 60;
  var LATEST_END = 23 * 60 + 45; // quick picks never push the end past 11:45 PM
  var QUICK_HOURS = [4, 5, 6, 7, 8]; // work hours; lunch is added on top
  var EDGE_GRAB_PX = 28;
  // Common times the handles stick to while dragging. Neighbors (6:00, 10:45) are still reachable.
  var SNAP_STARTS = [5 * 60 + 45]; // 5:45 AM
  var SNAP_ENDS = [23 * 60];       // 11:00 PM
  var SNAP_ZONE = 12;              // minutes of "pull" on each side of a snap time

  var $ = function (id) { return document.getElementById(id); };
  var track = $('track'), block = $('block'), marks = $('marks'), bubble = $('bubble');
  var hStart = $('hStart'), hEnd = $('hEnd');

  var state = { start: 12 * 60, end: 20 * 60 + 30, mode: 'regular' };
  try {
    var saved = JSON.parse(localStorage.getItem('breakPlanner') || 'null');
    if (saved && typeof saved.start === 'number') state = saved;
  } catch (e) {}

  function save() {
    try { localStorage.setItem('breakPlanner', JSON.stringify(state)); } catch (e) {}
  }

  function fmt(min) {
    min = ((min % 1440) + 1440) % 1440;
    var h = Math.floor(min / 60), m = min % 60;
    return ((h + 11) % 12 + 1) + ':' + (m < 10 ? '0' : '') + m;
  }
  function ampm(min) { min = ((min % 1440) + 1440) % 1440; return min < 720 ? 'AM' : 'PM'; }
  function pct(min) { return ((min - RANGE_START) / (RANGE_END - RANGE_START)) * 100; }
  function duration(min) {
    var h = Math.floor(min / 60), m = min % 60;
    if (!h) return m + 'm';
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }

  // Hour gridlines
  var hours = $('hours');
  for (var t = RANGE_START; t <= RANGE_END; t += 60) {
    var d = document.createElement('div');
    d.className = 'hour';
    d.style.top = pct(t) + '%';
    var h = (t / 60) % 24;
    d.innerHTML = '<span>' + ((h + 11) % 12 + 1) + (h < 12 ? 'a' : 'p') + '</span>';
    hours.appendChild(d);
  }
  SNAP_STARTS.concat(SNAP_ENDS).forEach(function (m) {
    var s = document.createElement('div');
    s.className = 'snap';
    s.style.top = pct(m) + '%';
    hours.appendChild(s);
  });

  function render() {
    var r = Schedule.compute(state.start, state.end, state.mode === 'gas' ? 'gas' : state.mode);

    document.querySelectorAll('.mode').forEach(function (b) {
      b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
    });

    block.style.top = pct(state.start) + '%';
    block.style.height = (pct(state.end) - pct(state.start)) + '%';
    hStart.setAttribute('aria-valuetext', fmt(state.start) + ' ' + ampm(state.start));
    hEnd.setAttribute('aria-valuetext', fmt(state.end) + ' ' + ampm(state.end));

    $('shiftTimes').textContent = fmt(r.start) + ' – ' + fmt(r.end);
    var lunch = r.events.reduce(function (a, e) { return a + (e.type === 'lunch' ? e.length : 0); }, 0);
    var work = r.length - lunch;
    $('shiftLen').textContent = duration(work) + (lunch ? ' + ' + duration(lunch) + ' lunch' : '');
    document.querySelectorAll('.len').forEach(function (b) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.hours) * 60 === work));
    });
    $('note').textContent = (r.notes || []).join(' · ');
    $('events').classList.toggle('many', r.events.length >= 4);

    var html = '', mhtml = '', n = 0;
    r.events.forEach(function (e) {
      var label = e.type === 'lunch' ? 'Lunch · ' + (e.length === 60 ? '1 hr' : '30 min') : 'Break ' + (++n);
      html += '<li class="ev ' + e.type + '"><div class="ev-label">' + label + '</div>' +
        '<div class="ev-time">' + fmt(e.start) + '<small>' + ampm(e.start) + '</small></div>' +
        '<div class="ev-end">until ' + fmt(e.start + e.length) + '</div></li>';
      mhtml += '<div class="mark ' + e.type + '" style="top:' + pct(e.start) + '%;height:' +
        (pct(e.start + e.length) - pct(e.start)) + '%"></div>';
    });
    if (!r.events.length) html = '<li class="note">No breaks</li>';
    $('events').innerHTML = html;
    marks.innerHTML = mhtml;
  }

  function buzz(strong) { if (navigator.vibrate) { try { navigator.vibrate(strong ? 18 : 4); } catch (e) {} } }

  function setTimes(start, end) {
    start = Math.max(RANGE_START, Math.min(start, RANGE_END - MIN_LEN));
    end = Math.max(start + MIN_LEN, Math.min(end, RANGE_END));
    if (start === state.start && end === state.end) return false;
    state.start = start;
    state.end = end;
    if (state.mode === 'gas') state.mode = 'regular';
    return true;
  }

  // ---- Dragging ----
  var drag = null;

  function rawMinuteAt(clientY) {
    var r = track.getBoundingClientRect();
    var f = (clientY - r.top) / r.height;
    return RANGE_START + f * (RANGE_END - RANGE_START);
  }
  function snapTo(points, raw) {
    for (var i = 0; i < points.length; i++) {
      if (Math.abs(raw - points[i]) <= SNAP_ZONE) return points[i];
    }
    return null;
  }
  function roundStep(raw) { return Math.round(raw / STEP) * STEP; }
  function yOf(min) {
    var r = track.getBoundingClientRect();
    return r.top + (pct(min) / 100) * r.height;
  }

  function showBubble() {
    var r = track.getBoundingClientRect();
    var which = drag.what === 'end' ? state.end : state.start;
    bubble.textContent = drag.what === 'move'
      ? fmt(state.start) + '–' + fmt(state.end)
      : fmt(which) + ' ' + ampm(which);
    bubble.style.left = (r.right + 8) + 'px';
    bubble.style.top = yOf(drag.what === 'end' ? state.end : state.start) + 'px';
    bubble.hidden = false;
  }

  track.addEventListener('pointerdown', function (ev) {
    ev.preventDefault();
    var m = rawMinuteAt(ev.clientY);
    var ys = yOf(state.start), ye = yOf(state.end), y = ev.clientY;
    var what;
    if (Math.abs(y - ys) <= EDGE_GRAB_PX && Math.abs(y - ys) <= Math.abs(y - ye)) what = 'start';
    else if (Math.abs(y - ye) <= EDGE_GRAB_PX) what = 'end';
    else if (y > ys && y < ye) what = 'move';
    else what = y < ys ? 'start' : 'end';

    drag = { what: what, id: ev.pointerId, offset: m - state.start, len: state.end - state.start };
    try { track.setPointerCapture(ev.pointerId); } catch (e) {}
    onMove(ev);
  });

  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var raw = rawMinuteAt(ev.clientY);
    var changed, snapped = null;
    if (drag.what === 'start') {
      snapped = snapTo(SNAP_STARTS, raw);
      changed = setTimes(snapped !== null ? snapped : roundStep(raw), state.end);
    } else if (drag.what === 'end') {
      snapped = snapTo(SNAP_ENDS, raw);
      changed = setTimes(state.start, snapped !== null ? snapped : roundStep(raw));
    } else {
      var rawStart = raw - drag.offset;
      var s = snapTo(SNAP_STARTS, rawStart);
      if (s === null) {
        var e = snapTo(SNAP_ENDS, rawStart + drag.len);
        s = e !== null ? e - drag.len : null;
      }
      snapped = s;
      if (s === null) s = roundStep(rawStart);
      s = Math.max(RANGE_START, Math.min(s, RANGE_END - drag.len));
      changed = setTimes(s, s + drag.len);
    }
    if (changed) { buzz(snapped !== null); render(); }
    showBubble();
  }

  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    drag = null;
    bubble.hidden = true;
    save();
  }

  track.addEventListener('pointermove', onMove);
  track.addEventListener('pointerup', onUp);
  track.addEventListener('pointercancel', onUp);

  // Keyboard support on handles
  function keyNudge(which) {
    return function (ev) {
      var d = { ArrowUp: -STEP, ArrowDown: STEP, ArrowLeft: -STEP, ArrowRight: STEP }[ev.key];
      if (!d) return;
      ev.preventDefault();
      if (which === 'start') setTimes(state.start + d, state.end);
      else setTimes(state.start, state.end + d);
      render(); save();
    };
  }
  hStart.addEventListener('keydown', keyNudge('start'));
  hEnd.addEventListener('keydown', keyNudge('end'));

  // Quick length picks: keep the start, set the end. If that passes 11:45 PM,
  // pin the end at 11:45 and move the start earlier instead.
  function setWorkHours(h) {
    var total = Schedule.totalForWork(h * 60);
    var start = state.start, end = start + total;
    if (end > LATEST_END) { end = LATEST_END; start = end - total; }
    setTimes(start, end);
  }

  var lengths = $('lengths');
  QUICK_HOURS.forEach(function (h) {
    var b = document.createElement('button');
    b.className = 'len';
    b.dataset.hours = h;
    b.textContent = h + 'h';
    b.addEventListener('click', function () {
      setWorkHours(h);
      buzz(); render(); save();
    });
    lengths.appendChild(b);
  });

  // Mode chips
  document.querySelectorAll('.mode').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.mode === 'sco') {
        state.mode = 'regular';
        setWorkHours(6);
      }
      state.mode = b.dataset.mode;
      if (state.mode === 'gas') {
        state.start = Schedule.GAS_MID.start;
        state.end = Schedule.GAS_MID.end;
      }
      render(); save();
    });
  });

  render();
})();
