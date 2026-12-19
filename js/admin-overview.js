(function () {
  'use strict';

  var SERIES_META = {
    total: { label: 'Combined Revenue', color: '#0d9488', area: 'rgba(13, 148, 136, 0.16)', barColor: 'rgba(13, 148, 136, 0.22)' },
    room: { label: 'Room Revenue', color: '#2563eb', area: 'rgba(37, 99, 235, 0.15)', barColor: 'rgba(37, 99, 235, 0.20)' },
    dining: { label: 'Restaurant Revenue', color: '#d97706', area: 'rgba(217, 119, 6, 0.16)', barColor: 'rgba(217, 119, 6, 0.22)' },
    collected: { label: 'Collected Payments', color: '#16a34a', area: 'rgba(22, 163, 74, 0.15)', barColor: 'rgba(22, 163, 74, 0.22)' }
  };

  var ROOM_TYPE_COLORS = {
    Deluxe: '#0f172a',
    Double: '#0d9488',
    Single: '#64748b'
  };

  var METHOD_COLORS = {
    CASH: '#0d9488',
    CARD: '#2563eb',
    ESEWA: '#16a34a',
    KHALTI: '#7c3aed',
    BANK_TRANSFER: '#475569',
    OTHER: '#94a3b8'
  };

  var state = {
    seriesKey: 'total',
    mode: 'cumulative',
    range: 14
  };

  function fmtRs (num, decimals) {
    var val = Number(num || 0);
    var d = typeof decimals === 'number' ? decimals : (Math.abs(val) >= 1000 && val % 1 === 0 ? 0 : 2);
    return 'Rs. ' + val.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtShortRs (num) {
    var val = Number(num || 0);
    if (val >= 1000000) return (val / 1000000).toFixed(1) + 'M';
    if (val >= 10000) return (val / 1000).toFixed(1) + 'k';
    if (val >= 1000) return (val / 1000).toFixed(2).replace(/\.?0+$/, '') + 'k';
    if (val === 0) return '0';
    return val % 1 === 0 ? String(val) : val.toFixed(0);
  }

  function fmtShortDate (iso) {
    if (!iso) return '';
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var m = parseInt(parts[1], 10) - 1;
    var d = parseInt(parts[2], 10);
    return (months[m] || parts[1]) + ' ' + d;
  }

  function escapeHtml (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function niceMax (val) {
    if (!val || val <= 0) return 100;
    var exp = Math.floor(Math.log10(val));
    var f = val / Math.pow(10, exp);
    var nf;
    if (f <= 1.2) nf = 1.2;
    else if (f <= 2) nf = 2;
    else if (f <= 2.5) nf = 2.5;
    else if (f <= 5) nf = 5;
    else nf = 10;
    return nf * Math.pow(10, exp);
  }

  function getDayValue (d, key) {
    if (key === 'room') return Number(d.roomRevenue || 0);
    if (key === 'dining') return Number(d.diningRevenue || 0);
    if (key === 'collected') return Number(d.collectedRevenue || 0);
    return Number(d.roomRevenue || 0) + Number(d.diningRevenue || 0);
  }

  function getBaseline (data, key) {
    var b = data.baselines || {};
    if (key === 'room') return Number(b.room || 0);
    if (key === 'dining') return Number(b.dining || 0);
    if (key === 'collected') return Number(b.collected || 0);
    return Number(b.room || 0) + Number(b.dining || 0);
  }

  function buildPoints (data, key, mode, range) {
    var allDays = Array.isArray(data.series) ? data.series : [];
    var sliceStart = Math.max(0, allDays.length - range);

    var running = getBaseline(data, key);
    for (var i = 0; i < sliceStart; i++) {
      running += getDayValue(allDays[i], key);
    }
    var startVal = running;

    var pts = [];
    for (var j = sliceStart; j < allDays.length; j++) {
      var d = allDays[j];
      var daily = getDayValue(d, key);
      running += daily;
      pts.push({
        date: d.date,
        label: fmtShortDate(d.date),
        daily: daily,
        cumulative: running,
        value: mode === 'cumulative' ? running : daily,
        bookings: Number(d.bookingsCount || 0),
        orders: Number(d.ordersCount || 0),
        volume: Number(d.bookingsCount || 0) + Number(d.ordersCount || 0)
      });
    }

    var periodAdded = running - startVal;
    var lastVal = pts.length ? pts[pts.length - 1].value : 0;
    var totalRangeVal = mode === 'cumulative' ? running : periodAdded;

    return {
      pts: pts,
      startVal: startVal,
      endVal: running,
      periodAdded: periodAdded,
      lastVal: lastVal,
      displayHeadline: totalRangeVal
    };
  }

  function renderTradingChart (data) {
    var host = document.getElementById('ovTradingChart');
    if (!host) return;

    var meta = SERIES_META[state.seriesKey] || SERIES_META.total;
    var computed = buildPoints(data, state.seriesKey, state.mode, state.range);
    var pts = computed.pts;

    var headlineEl = document.getElementById('ovChartHeadline');
    var labelEl = document.getElementById('ovChartSeriesLabel');
    var deltaEl = document.getElementById('ovChartDelta');
    var subEl = document.getElementById('ovChartSub');

    if (labelEl) labelEl.textContent = meta.label + (state.mode === 'cumulative' ? ' (Cumulative)' : ' (Daily)');
    if (headlineEl) headlineEl.textContent = fmtRs(computed.displayHeadline, 2);

    var totalBookingsInRange = pts.reduce(function (s, p) { return s + p.bookings; }, 0);
    var totalOrdersInRange = pts.reduce(function (s, p) { return s + p.orders; }, 0);

    if (deltaEl) {
      if (computed.periodAdded > 0) {
        var pctText = '';
        if (computed.startVal > 0) {
          var pct = (computed.periodAdded / computed.startVal) * 100;
          pctText = ' (' + pct.toFixed(1) + '%)';
        }
        deltaEl.className = 'ov-delta ov-delta-pos';
        deltaEl.textContent = '+' + fmtRs(computed.periodAdded, 0) + pctText + ' in ' + state.range + 'd';
      } else {
        deltaEl.className = 'ov-delta ov-delta-flat';
        deltaEl.textContent = 'No new revenue in ' + state.range + 'd';
      }
    }
    if (subEl) {
      subEl.textContent = totalBookingsInRange + (totalBookingsInRange === 1 ? ' booking' : ' bookings') +
        ' · ' + totalOrdersInRange + (totalOrdersInRange === 1 ? ' dining order' : ' dining orders');
    }

    var W = 760;
    var H = 264;
    var pad = { top: 20, right: 68, bottom: 32, left: 10 };
    var plotW = W - pad.left - pad.right;
    var plotH = H - pad.top - pad.bottom;

    var values = pts.map(function (p) { return p.value; });
    var rawMax = Math.max.apply(null, values.concat([0]));
    var yMax = niceMax(rawMax === 0 ? 100 : rawMax * 1.12);
    var yMin = 0;

    if (state.mode === 'cumulative' && pts.length > 1) {
      var rawMin = Math.min.apply(null, values);
      if (rawMin > 0 && rawMax > rawMin) {
        var spread = rawMax - rawMin;
        yMin = Math.max(0, rawMin - spread * 0.25);
        yMax = rawMax + spread * 0.18;
      }
    }

    var ySpan = Math.max(1, yMax - yMin);
    var maxVol = Math.max.apply(null, pts.map(function (p) { return p.volume; }).concat([1]));

    var xAt = function (idx) {
      if (pts.length <= 1) return pad.left + plotW / 2;
      return pad.left + (idx / (pts.length - 1)) * plotW;
    };
    var yAt = function (val) {
      return pad.top + (1 - (val - yMin) / ySpan) * plotH;
    };

    var gradId = 'ovAreaGrad_' + state.seriesKey;
    var svgParts = [];
    svgParts.push('<svg viewBox="0 0 ' + W + ' ' + H + '" class="ov-trading-svg" role="img" aria-label="' + escapeHtml(meta.label) + ' chart">');
    svgParts.push('<defs>');
    svgParts.push('<linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">');
    svgParts.push('<stop offset="0%" stop-color="' + meta.color + '" stop-opacity="0.22"/>');
    svgParts.push('<stop offset="100%" stop-color="' + meta.color + '" stop-opacity="0.01"/>');
    svgParts.push('</linearGradient>');
    svgParts.push('</defs>');

    // Horizontal grid lines + right-aligned price ticks
    var tickCount = 4;
    for (var t = 0; t <= tickCount; t++) {
      var tv = yMin + (ySpan * t) / tickCount;
      var ty = yAt(tv);
      svgParts.push('<line x1="' + pad.left + '" y1="' + ty.toFixed(1) + '" x2="' + (W - pad.right) + '" y2="' + ty.toFixed(1) + '" stroke="#e9eef3" stroke-width="1" stroke-dasharray="' + (t === 0 ? 'none' : '2,3') + '"/>');
      svgParts.push('<text x="' + (W - pad.right + 8) + '" y="' + (ty + 3.5).toFixed(1) + '" class="ov-axis-text">' + fmtShortRs(tv) + '</text>');
    }

    // Subtle bottom volume histogram (trading terminal feel)
    var barGap = Math.max(1.5, Math.min(6, plotW / Math.max(1, pts.length) * 0.25));
    var volBarW = Math.max(3, Math.min(18, (plotW / Math.max(1, pts.length)) - barGap));
    var volMaxH = Math.round(plotH * 0.20);
    var baseY = pad.top + plotH;

    for (var v = 0; v < pts.length; v++) {
      var vp = pts[v];
      if (vp.volume > 0 && state.mode === 'cumulative') {
        var vh = Math.max(3, (vp.volume / maxVol) * volMaxH);
        var vx = Math.max(pad.left, Math.min(W - pad.right - volBarW, xAt(v) - volBarW / 2));
        svgParts.push('<rect x="' + vx.toFixed(1) + '" y="' + (baseY - vh).toFixed(1) + '" width="' + volBarW.toFixed(1) + '" height="' + vh.toFixed(1) + '" rx="1.5" fill="#e2e8f0" opacity="0.85"/>');
      }
    }

    if (state.mode === 'daily') {
      // Daily crisp bar chart
      var dailyBarW = Math.max(5, Math.min(28, (plotW / Math.max(1, pts.length)) * 0.62));
      for (var bi = 0; bi < pts.length; bi++) {
        var bp = pts[bi];
        var bx = Math.max(pad.left, Math.min(W - pad.right - dailyBarW, xAt(bi) - dailyBarW / 2));
        if (bp.value > 0) {
          var by = yAt(bp.value);
          var bh = Math.max(2, baseY - by);
          svgParts.push('<rect class="ov-daily-bar" data-idx="' + bi + '" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + dailyBarW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="' + meta.color + '" opacity="0.88"/>');
        } else {
          svgParts.push('<rect x="' + bx.toFixed(1) + '" y="' + (baseY - 2).toFixed(1) + '" width="' + dailyBarW.toFixed(1) + '" height="2" rx="1" fill="#e2e8f0"/>');
        }
      }
    } else if (pts.length > 0) {
      // Trading area + line curve
      var lineCoords = pts.map(function (p, idx) {
        return xAt(idx).toFixed(1) + ',' + yAt(p.value).toFixed(1);
      });
      var pathLine = 'M' + lineCoords.join(' L');
      var pathArea = pathLine + ' L' + xAt(pts.length - 1).toFixed(1) + ',' + baseY.toFixed(1) + ' L' + xAt(0).toFixed(1) + ',' + baseY.toFixed(1) + ' Z';
      svgParts.push('<path d="' + pathArea + '" fill="url(#' + gradId + ')"/>');
      svgParts.push('<path d="' + pathLine + '" fill="none" stroke="' + meta.color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>');

      // Right-pinned current value dashed line + badge
      var lastPt = pts[pts.length - 1];
      var lastY = yAt(lastPt.value);
      svgParts.push('<line x1="' + pad.left + '" y1="' + lastY.toFixed(1) + '" x2="' + (W - pad.right) + '" y2="' + lastY.toFixed(1) + '" stroke="' + meta.color + '" stroke-width="1" stroke-dasharray="3,3" opacity="0.55"/>');
      svgParts.push('<circle cx="' + xAt(pts.length - 1).toFixed(1) + '" cy="' + lastY.toFixed(1) + '" r="4" fill="#ffffff" stroke="' + meta.color + '" stroke-width="2.2"/>');
      var badgeY = Math.max(pad.top - 9, Math.min(baseY - 10, lastY - 9));
      svgParts.push('<rect x="' + (W - pad.right + 2) + '" y="' + badgeY.toFixed(1) + '" width="62" height="18" rx="3" fill="' + meta.color + '"/>');
      svgParts.push('<text x="' + (W - pad.right + 33) + '" y="' + (badgeY + 12.2).toFixed(1) + '" text-anchor="middle" class="ov-price-tag">' + fmtShortRs(lastPt.value) + '</text>');
    }

    // X-axis date ticks (evenly spaced, no crowding)
    var maxXTicks = state.range <= 7 ? 7 : (state.range <= 14 ? 7 : 6);
    var step = Math.max(1, Math.ceil((pts.length - 1) / (maxXTicks - 1)));
    for (var xi = 0; xi < pts.length; xi += step) {
      svgParts.push('<text x="' + xAt(xi).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="' + (xi === 0 ? 'start' : 'middle') + '" class="ov-axis-text">' + pts[xi].label + '</text>');
    }
    if (pts.length > 1 && (pts.length - 1) % step !== 0) {
      svgParts.push('<text x="' + xAt(pts.length - 1).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="end" class="ov-axis-text">' + pts[pts.length - 1].label + '</text>');
    }

    // Interactive crosshair elements (hidden until hover)
    svgParts.push('<g id="ovCrosshair" style="display:none;pointer-events:none;">');
    svgParts.push('<line id="ovCrossV" x1="0" y1="' + pad.top + '" x2="0" y2="' + baseY + '" stroke="#64748b" stroke-width="1" stroke-dasharray="2,2"/>');
    svgParts.push('<line id="ovCrossH" x1="' + pad.left + '" y1="0" x2="' + (W - pad.right) + '" y2="0" stroke="#64748b" stroke-width="1" stroke-dasharray="2,2"/>');
    svgParts.push('<circle id="ovCrossDot" cx="0" cy="0" r="5" fill="#ffffff" stroke="' + meta.color + '" stroke-width="2.5"/>');
    svgParts.push('</g>');

    // Invisible hover capture overlay
    svgParts.push('<rect id="ovHitLayer" x="' + pad.left + '" y="' + pad.top + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair;"/>');
    svgParts.push('</svg>');

    var emptyNote = rawMax === 0
      ? '<div class="ov-empty-caption">No recorded ' + escapeHtml(meta.label.toLowerCase()) + ' yet in this window. Live activity will plot here automatically.</div>'
      : '';

    host.innerHTML = svgParts.join('') + '<div id="ovChartTooltip" class="ov-tooltip" style="display:none;"></div>' + emptyNote;

    // Bind pointer crosshair interactions
    var hitLayer = host.querySelector('#ovHitLayer');
    var svgEl = host.querySelector('svg');
    var cross = host.querySelector('#ovCrosshair');
    var crossV = host.querySelector('#ovCrossV');
    var crossH = host.querySelector('#ovCrossH');
    var crossDot = host.querySelector('#ovCrossDot');
    var tooltip = host.querySelector('#ovChartTooltip');

    if (hitLayer && svgEl && pts.length > 0) {
      var showAt = function (clientX) {
        var rect = svgEl.getBoundingClientRect();
        var relX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
        var norm = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
        var idx = Math.round(norm * (pts.length - 1));
        var pt = pts[idx];
        if (!pt) return;

        var cx = xAt(idx);
        var cy = yAt(pt.value);
        cross.style.display = 'block';
        crossV.setAttribute('x1', cx.toFixed(1));
        crossV.setAttribute('x2', cx.toFixed(1));
        crossH.setAttribute('y1', cy.toFixed(1));
        crossH.setAttribute('y2', cy.toFixed(1));
        crossDot.setAttribute('cx', cx.toFixed(1));
        crossDot.setAttribute('cy', cy.toFixed(1));

        var dayLine = state.mode === 'cumulative' && pt.daily > 0
          ? '<div class="ov-tt-row"><span>Day Added</span><span class="ov-tt-pos">+' + fmtRs(pt.daily, 2) + '</span></div>'
          : '';
        var actText = pt.bookings + ' booking' + (pt.bookings === 1 ? '' : 's') + ' · ' + pt.orders + ' order' + (pt.orders === 1 ? '' : 's');

        tooltip.innerHTML =
          '<div class="ov-tt-date">' + escapeHtml(pt.label + ' (' + pt.date + ')') + '</div>' +
          '<div class="ov-tt-val">' + fmtRs(pt.value, 2) + '</div>' +
          dayLine +
          '<div class="ov-tt-meta">' + escapeHtml(actText) + '</div>';
        tooltip.style.display = 'block';

        var hostRect = host.getBoundingClientRect();
        var pxX = (cx / W) * hostRect.width;
        var pxY = (cy / H) * hostRect.height;
        var ttW = tooltip.offsetWidth || 168;
        var leftPx = pxX + 14;
        if (leftPx + ttW > hostRect.width - 8) leftPx = Math.max(8, pxX - ttW - 14);
        var topPx = Math.max(6, Math.min(hostRect.height - 90, pxY - 24));
        tooltip.style.left = leftPx + 'px';
        tooltip.style.top = topPx + 'px';
      };

      var hideCross = function () {
        cross.style.display = 'none';
        tooltip.style.display = 'none';
      };

      hitLayer.addEventListener('mousemove', function (e) { showAt(e.clientX); });
      hitLayer.addEventListener('mouseleave', hideCross);
      hitLayer.addEventListener('touchmove', function (e) {
        if (e.touches && e.touches[0]) showAt(e.touches[0].clientX);
      }, { passive: true });
      hitLayer.addEventListener('touchend', hideCross);
    }
  }

  function renderDonut (containerId, legendId, items, opts) {
    var host = document.getElementById(containerId);
    var legendHost = document.getElementById(legendId);
    if (!host) return;

    var total = items.reduce(function (s, it) { return s + Number(it.value || 0); }, 0);
    var size = (opts && opts.size) || 156;
    var strokeW = (opts && opts.strokeWidth) || 22;
    var radius = (size - strokeW) / 2;
    var circ = 2 * Math.PI * radius;
    var cx = size / 2;
    var cy = size / 2;

    var svg = [];
    svg.push('<svg viewBox="0 0 ' + size + ' ' + size + '" class="ov-donut-svg" style="width:' + size + 'px;height:' + size + 'px;">');
    svg.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + radius + '" fill="none" stroke="#f1f5f9" stroke-width="' + strokeW + '"/>');

    if (total > 0) {
      var offset = 0;
      items.forEach(function (it, idx) {
        var val = Number(it.value || 0);
        if (val <= 0) return;
        var frac = val / total;
        var dash = Math.max(0.5, frac * circ);
        var gap = items.filter(function (x) { return Number(x.value || 0) > 0; }).length > 1 ? 2 : 0;
        var visibleDash = Math.max(0.5, dash - gap);
        var attrs = 'class="ov-donut-seg" data-idx="' + idx + '"';
        if (opts && opts.onClickHref) {
          attrs += ' style="cursor:pointer;"';
        }
        svg.push(
          '<circle ' + attrs +
          ' cx="' + cx + '" cy="' + cy + '" r="' + radius + '"' +
          ' fill="none" stroke="' + it.color + '" stroke-width="' + strokeW + '"' +
          ' stroke-dasharray="' + visibleDash.toFixed(2) + ' ' + (circ - visibleDash).toFixed(2) + '"' +
          ' stroke-dashoffset="' + (-offset).toFixed(2) + '"' +
          ' transform="rotate(-90 ' + cx + ' ' + cy + ')"/>'
        );
        offset += dash;
      });
    }

    svg.push('</svg>');
    var centerVal = (opts && opts.centerValue) ? opts.centerValue(total) : String(total);
    var centerLbl = (opts && opts.centerLabel) || 'Total';

    host.innerHTML =
      '<div class="ov-donut-wrap">' +
      svg.join('') +
      '<div class="ov-donut-center">' +
      '<div class="ov-donut-val">' + escapeHtml(centerVal) + '</div>' +
      '<div class="ov-donut-lbl">' + escapeHtml(centerLbl) + '</div>' +
      '</div></div>';

    if (legendHost) {
      var rows = items.map(function (it, idx) {
        var val = Number(it.value || 0);
        var pct = total > 0 ? Math.round((val / total) * 100) : 0;
        var displayVal = opts && opts.formatValue ? opts.formatValue(val) : String(val);
        var isLink = opts && opts.onClickHref;
        var tagStart = isLink
          ? '<a href="' + opts.onClickHref + '"' + (it.filter ? ' data-filter="' + escapeHtml(it.filter) + '"' : '') + ' class="ov-legend-row overview-nav-link" data-idx="' + idx + '">'
          : '<div class="ov-legend-row" data-idx="' + idx + '">';
        var tagEnd = isLink ? '</a>' : '</div>';
        return (
          tagStart +
          '<span class="ov-legend-name"><span class="ov-swatch" style="background:' + it.color + ';"></span>' + escapeHtml(it.label) + '</span>' +
          '<span class="ov-legend-nums"><span class="ov-legend-val">' + escapeHtml(displayVal) + '</span><span class="ov-legend-pct">' + pct + '%</span></span>' +
          tagEnd
        );
      });
      legendHost.innerHTML = rows.join('');

      // Sync hover highlight between legend & donut segments
      var segs = host.querySelectorAll('.ov-donut-seg');
      var legRows = legendHost.querySelectorAll('.ov-legend-row');
      var centerValEl = host.querySelector('.ov-donut-val');
      var centerLblEl = host.querySelector('.ov-donut-lbl');

      var setHighlight = function (activeIdx) {
        segs.forEach(function (s) {
          var isMatch = activeIdx === null || Number(s.getAttribute('data-idx')) === activeIdx;
          s.style.opacity = isMatch ? '1' : '0.32';
          s.style.strokeWidth = (activeIdx !== null && Number(s.getAttribute('data-idx')) === activeIdx)
            ? String(strokeW + 4)
            : String(strokeW);
        });
        legRows.forEach(function (r) {
          var isMatch = activeIdx !== null && Number(r.getAttribute('data-idx')) === activeIdx;
          r.classList.toggle('is-active', isMatch);
        });
        if (centerValEl && centerLblEl) {
          if (activeIdx === null) {
            centerValEl.textContent = centerVal;
            centerLblEl.textContent = centerLbl;
          } else {
            var item = items[activeIdx];
            if (item) {
              var pct = total > 0 ? Math.round((Number(item.value || 0) / total) * 100) : 0;
              centerValEl.textContent = pct + '%';
              centerLblEl.textContent = item.label;
            }
          }
        }
      };

      segs.forEach(function (s) {
        var i = Number(s.getAttribute('data-idx'));
        s.addEventListener('mouseenter', function () { setHighlight(i); });
        s.addEventListener('mouseleave', function () { setHighlight(null); });
        if (opts && opts.onClickHref) {
          s.addEventListener('click', function () {
            var rowLink = legendHost.querySelector('.ov-legend-row[data-idx="' + i + '"]');
            if (rowLink) rowLink.click();
          });
        }
      });
      legRows.forEach(function (r) {
        var i = Number(r.getAttribute('data-idx'));
        r.addEventListener('mouseenter', function () { setHighlight(i); });
        r.addEventListener('mouseleave', function () { setHighlight(null); });
      });
    }
  }

  function renderPaymentMethods (data) {
    var host = document.getElementById('ovPaymentMethods');
    if (!host) return;
    var methods = Array.isArray(data.paymentMethods) ? data.paymentMethods : [];
    var total = methods.reduce(function (s, m) { return s + Number(m.amount || 0); }, 0);
    if (!methods.length || total <= 0) {
      host.innerHTML = '<div class="text-muted small py-2">No settled payments recorded yet.</div>';
      return;
    }
    var html = methods.map(function (m) {
      var pct = Math.max(0, Math.min(100, Math.round((Number(m.amount || 0) / total) * 100)));
      var color = METHOD_COLORS[String(m.method || '').toUpperCase()] || '#64748b';
      var label = String(m.method || 'Other').replace(/_/g, ' ');
      label = label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
      if (label === 'Esewa') label = 'eSewa';
      return (
        '<div class="ov-method-row">' +
        '<div class="d-flex justify-content-between align-items-baseline mb-1">' +
        '<span class="small text-dark">' + escapeHtml(label) + '</span>' +
        '<span class="small ov-num text-muted">' + fmtRs(m.amount, 0) + ' <span class="ml-1 text-dark">' + pct + '%</span></span>' +
        '</div>' +
        '<div class="ov-thin-track"><div class="ov-thin-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
        '</div>'
      );
    }).join('');
    host.innerHTML = html;
  }

  function initOverview () {
    var rawEl = document.getElementById('overviewAnalyticsData');
    if (!rawEl) return;
    var data;
    try {
      data = JSON.parse(rawEl.textContent || '{}');
    } catch (e) {
      return;
    }

    renderTradingChart(data);

    // Room Type Revenue Donut
    var roomItems = (data.roomTypeMix || []).map(function (r) {
      return {
        label: r.type + ' (' + r.count + ')',
        value: Number(r.revenue || 0),
        color: ROOM_TYPE_COLORS[r.type] || '#64748b'
      };
    });
    renderDonut('ovRoomTypeDonut', 'ovRoomTypeLegend', roomItems, {
      size: 168,
      strokeWidth: 24,
      centerLabel: 'Room Mix',
      centerValue: function (t) { return 'Rs.' + fmtShortRs(t); },
      formatValue: function (v) { return fmtRs(v, 0); }
    });

    // Reservation Status Donut
    var statusItems = (data.statusMix || []).map(function (s) {
      return {
        label: s.label,
        value: Number(s.count || 0),
        color: s.color,
        filter: s.key
      };
    });
    renderDonut('ovStatusDonut', 'ovStatusLegend', statusItems, {
      size: 148,
      strokeWidth: 20,
      centerLabel: 'Bookings',
      centerValue: function (t) { return String(t); },
      onClickHref: '#reservation'
    });

    // Room Readiness / Housekeeping Donut
    var hkItems = (data.housekeepingMix || []).map(function (h) {
      return {
        label: h.label,
        value: Number(h.count || 0),
        color: h.color
      };
    });
    renderDonut('ovHousekeepingDonut', 'ovHousekeepingLegend', hkItems, {
      size: 148,
      strokeWidth: 20,
      centerLabel: 'Rooms',
      centerValue: function (t) { return String(t); },
      onClickHref: '#housekeeping'
    });

    renderPaymentMethods(data);

    // Segmented controls for Trading Chart
    document.querySelectorAll('[data-ov-series]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.seriesKey = btn.getAttribute('data-ov-series') || 'total';
        document.querySelectorAll('[data-ov-series]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        renderTradingChart(data);
      });
    });
    document.querySelectorAll('[data-ov-range]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.range = parseInt(btn.getAttribute('data-ov-range') || '14', 10);
        document.querySelectorAll('[data-ov-range]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        renderTradingChart(data);
      });
    });
    document.querySelectorAll('[data-ov-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.mode = btn.getAttribute('data-ov-mode') || 'cumulative';
        document.querySelectorAll('[data-ov-mode]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        renderTradingChart(data);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOverview);
  } else {
    initOverview();
  }
})();
