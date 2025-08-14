// Utility
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const fmt$ = n => n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
const fmtPct = x => (x * 100).toFixed(2) + '%';

// Date helpers
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x };
const monthEnd = d => { const x = new Date(d); x.setMonth(x.getMonth() + 1, 0); x.setHours(0, 0, 0, 0); return x };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// APY schedule rows
const schedEl = $('#sched');
function addSchedRow(apy = 4.0, months = 12) {
    const row = document.createElement('div');
    row.className = 'apyrow';
    row.innerHTML = `
        <div class="field"><label>APY %</label><input type="number" step="0.01" min="0" value="${apy}"></div>
        <div class="field"><label>Months</label><input type="number" min="0" value="${months}"></div>
        <button class="btn danger" title="Remove">Remove</button>
    `;
    row.querySelector('button').onclick = () => row.remove();
    schedEl.appendChild(row);
}

// Build deposit schedule (set of dates)
function depositDates({ startDate, months, freq, monthDay, firstPay }) {
    const set = new Set();
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);

    if (freq === 'none') return set;
    if (freq === 'monthly') {
        let d = new Date(start);
        for (let i = 0; i < months; i++) {
            const m = new Date(d.getFullYear(), d.getMonth() + i, Math.min(monthDay, 28));
            if (m >= start && m < end) set.add(m.toISOString().slice(0, 10));
        }
        return set;
    }
    if (freq === 'twicemonth') {
        let d = new Date(start);
        for (let i = 0; i < months; i++) {
            const a = new Date(d.getFullYear(), d.getMonth() + i, 1);
            const b = new Date(d.getFullYear(), d.getMonth() + i, 15);
            [a, b].forEach(m => { if (m >= start && m < end) set.add(m.toISOString().slice(0, 10)); });
        }
        return set;
    }
    if (freq === 'biweekly') {
        if (!firstPay) return set;
        let d = new Date(firstPay);
        d.setHours(0, 0, 0, 0);
        while (d < end) { if (d >= start) set.add(d.toISOString().slice(0, 10)); d = addDays(d, 14); }
        return set;
    }
    if (freq === 'weekly') {
        let d = new Date(start);
        while (d < end) { set.add(d.toISOString().slice(0, 10)); d = addDays(d, 7); }
        return set;
    }
    return set;
}

// Expand APY schedule by day
function apyTimeline({ startDate, months, rows }) {
    const start = new Date(startDate); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setMonth(end.getMonth() + months);
    const days = [];
    // Build month blocks from rows
    let monthCursor = 0; let i = 0;
    while (monthCursor < months) {
        const row = rows[i] || rows[rows.length - 1];
        const mlen = Math.min(row.months, months - monthCursor);
        for (let m = 0; m < mlen; m++) {
            const mStart = new Date(start.getFullYear(), start.getMonth() + monthCursor + m, 1);
            const mEnd = new Date(start.getFullYear(), start.getMonth() + monthCursor + m + 1, 1);
            for (let d = new Date(mStart); d < mEnd && d < end; d = addDays(d, 1)) {
                days.push({ date: new Date(d), apy: row.apy / 100 });
            }
        }
        monthCursor += mlen; i++;
    }
    return days;
}

function simulate(cfg) {
    const t0 = performance.now();
    const depDates = depositDates(cfg);
    const timeline = apyTimeline({ startDate: cfg.startDate, months: cfg.months, rows: cfg.apyRows });
    let bal = cfg.startBal;
    let totalContrib = 0;
    const monthly = []; // per-month metrics

    // iterate days
    let currentMonth = new Date(cfg.startDate).getMonth();
    let interestMonth = 0, contribMonth = 0;

    for (const day of timeline) {
        const key = day.date.toISOString().slice(0, 10);
        // apply recurring deposit at start of day
        if (cfg.recAmt > 0 && depDates.has(key)) {
            bal += cfg.recAmt; totalContrib += cfg.recAmt; contribMonth += cfg.recAmt;
        }
        // daily compounding
        const dailyRate = day.apy / 365;
        const interest = bal * dailyRate;
        bal += interest; interestMonth += interest;

        // month roll
        if (day.date.getMonth() !== currentMonth) {
            const prev = addDays(new Date(day.date), -1);
            monthly.push({ month: prev.toLocaleString(undefined, { month: 'short', year: 'numeric' }), endBal: bal - interest, contrib: contribMonth, interest: interestMonth - interest });
            currentMonth = day.date.getMonth();
            interestMonth = 0; contribMonth = 0;
        }
    }
    // push last month
    if (timeline.length) {
        const last = timeline[timeline.length - 1].date;
        monthly.push({ month: last.toLocaleString(undefined, { month: 'short', year: 'numeric' }), endBal: bal, contrib: contribMonth, interest: interestMonth });
    }

    const t1 = performance.now();
    return { finalBalance: bal, totalContrib, interest: bal - cfg.startBal - totalContrib, monthly, ms: (t1 - t0).toFixed(1) };
}

function render(res) {
    $('#finalBal').textContent = fmt$((res.finalBalance));
    $('#contribs').textContent = fmt$(res.totalContrib);
    $('#interest').textContent = fmt$(res.interest);
    const eff = res.finalBalance > 0 ? (res.interest / ((res.finalBalance - res.interest / 2))) : 0; // rough effective rate
    $('#effApy').textContent = ((res.interest / Math.max(1, (res.totalContrib + parseFloat($('#startBal').value)))) * 100).toFixed(2) + '%';
    $('#runtime').textContent = `Sim time: ${res.ms} ms`;

    const tbody = $('#tbl tbody');
    tbody.innerHTML = '';
    res.monthly.forEach(r => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${r.month}</td><td>${fmt$(r.endBal)}</td><td>${fmt$(r.contrib)}</td><td>${fmt$(r.interest)}</td>`;
        tbody.appendChild(tr);
    })
}

function collectCfg() {
    const startDate = $('#startDate').value || new Date().toISOString().slice(0, 10);
    const months = parseInt($('#months').value || '12', 10);
    const startBal = parseFloat($('#startBal').value || '0');
    const recAmt = parseFloat($('#recAmt').value || '0');
    const freq = $('#freq').value;
    const monthDay = parseInt($('#monthDay').value || '1', 10);
    const firstPay = $('#firstPay').value;
    const apyRows = $$('#sched .apyrow').map(r => ({ apy: parseFloat(r.querySelector('input[type="number"]').value || '0'), months: parseInt(r.querySelectorAll('input[type="number"]')[1].value || '0', 10) }));
    return { startDate, months, startBal, recAmt, freq, monthDay, firstPay, apyRows };
}

function toCSV(res) {
    const header = ['Month', 'End Balance', 'Contrib', 'Interest'];
    const rows = res.monthly.map(r => [r.month, r.endBal, r.contrib, r.interest]);
    let csv = header.join(',') + '\n';
    rows.forEach(r => { csv += r.join(',') + '\n'; });
    return csv;
}

// Dynamic freq options visibility
function syncFreqOpts() {
    const v = $('#freq').value;
    $$('#freqOpts [data-opt]').forEach(el => {
        const key = el.getAttribute('data-opt');
        el.style.display = (v === key) ? 'block' : 'none';
    })
}

// Init
(function init() {
    // defaults
    const today = new Date();
    $('#startDate').value = today.toISOString().slice(0, 10);
    $('#firstPay').value = today.toISOString().slice(0, 10);
    $('#freq').value = 'twicemonth';
    schedEl.innerHTML = '';
    addSchedRow(4.5, 3); addSchedRow(4.0, 9);
    syncFreqOpts();

    $('#addRow').onclick = () => addSchedRow(4.0, 1);
    $('#freq').onchange = syncFreqOpts;
    $('#run').onclick = () => { const res = simulate(collectCfg()); render(res); };
    $('#csv').onclick = () => { const res = simulate(collectCfg()); const blob = new Blob([toCSV(res)], { type: 'text/csv' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'hysa_schedule.csv'; a.click(); URL.revokeObjectURL(url); };

    // First render
    $('#run').click();

    document.addEventListener('DOMContentLoaded', () => {
        const modal = $('#guideModal');
        const infoIcon = $('#infoIcon');
        const closeButton = $('#closeButton');

        if (infoIcon) {
            infoIcon.onclick = () => {
                modal.style.display = 'block';
            };
        }

        if (closeButton) {
            closeButton.onclick = () => {
                modal.style.display = 'none';
            };
        }

        window.onclick = (event) => {
            if (event.target === modal) {
                modal.style.display = 'none';
            }
        };
    });
})();
