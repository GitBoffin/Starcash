/* Lets a customer choose the currency and place to be paid (Withdraw and Sell Stars).
   Naira keeps the normal Nigerian bank form. Rand is paid to a bank account. Every other currency is paid to a mobile money wallet. */
(function () {
  const WHERE = {
    NGN: 'Nigeria, bank account', ZAR: 'South Africa, bank account', GHS: 'Ghana, mobile money', KES: 'Kenya, mobile money',
    XOF: 'West Africa (CFA), mobile money', XAF: 'Central Africa (CFA), mobile money', EGP: 'Egypt, mobile money', TZS: 'Tanzania, mobile money',
  };
  const mk = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'class') n.className = v; else if (v !== undefined && v !== null) n.setAttribute(k, v); });
    kids.flat().forEach((c) => n.append(c));
    return n;
  };
  const tryRate = (c) => (window.SMC && SMC.rateOf ? SMC.rateOf(c) : 0);

  function attach(form, o) {
    const state = { cur: 'NGN', kind: 'bank', picked: false, cfg: null, run: 0 };
    const wrap = mk('div', { class: 'pdest', hidden: '' });
    const sel = mk('select', { name: 'payCurrency', 'aria-label': 'Currency to be paid in' });
    const box = mk('div', { class: 'pfields' });
    const note = mk('p', { class: 'small', style: 'margin:2px 2px 10px;opacity:.8', 'aria-live': 'polite' });
    wrap.append(mk('label', {}, 'Receive your money in', sel), box, note);
    o.anchor.parentNode.insertBefore(wrap, o.anchor);

    const legacyInputs = () => (o.legacyInputs || []).map((n) => (typeof n === 'string' ? form.elements[n] : n)).filter(Boolean);
    const field = (label, input) => mk('label', {}, label, input);
    const read = (name) => { const e = box.querySelector('[name="' + name + '"]'); return e ? e.value.trim() : ''; };

    function updateNote() {
      if (state.cur === 'NGN') { note.textContent = ''; return; }
      const n = Number(o.amountNaira ? o.amountNaira() : 0), r = tryRate(state.cur);
      if (!(r > 0)) { note.textContent = 'The ' + state.cur + ' rate is loading. The final amount is fixed when you confirm.'; return; }
      note.textContent = n > 0
        ? 'You receive about ' + state.cur + ' ' + (n * r).toLocaleString('en-NG', { maximumFractionDigits: state.cur === 'XAF' || state.cur === 'XOF' || state.cur === 'TZS' ? 0 : 2 }) + '. The exact amount is fixed when you confirm.'
        : 'Paid in ' + state.cur + ' at the rate when you confirm.';
    }

    async function build() {
      const run = ++state.run, cur = state.cur;
      const nat = cur === 'NGN';
      legacyInputs().forEach((i) => { i.disabled = !nat; });
      (o.legacyBlocks || []).forEach((b) => { const e = typeof b === 'string' ? document.querySelector(b) : b; if (e) e.hidden = !nat; });
      box.replaceChildren();
      updateNote();
      if (nat) return;
      state.kind = (state.cfg.payoutKinds || {})[cur] || 'mobile';
      const pick = mk('select', { name: state.kind === 'bank' ? 'bankCode' : 'operator', required: '' }, mk('option', { value: '' }, 'Loading...'));
      box.append(field(state.kind === 'bank' ? 'Bank' : 'Mobile money network', pick));
      if (state.kind === 'bank') {
        box.append(field('Account number', mk('input', { name: 'accountNumber', inputmode: 'numeric', autocomplete: 'off', maxlength: '20', placeholder: 'Account number' })));
        box.append(field('Name on the account', mk('input', { name: 'accountName', autocomplete: 'off', maxlength: '100' })));
      } else {
        box.append(field('Wallet number', mk('input', { name: 'mobileNumber', inputmode: 'tel', autocomplete: 'off', maxlength: '20', placeholder: 'With country code, e.g. 233241234567' })));
        box.append(field('Name on the wallet (optional)', mk('input', { name: 'accountName', autocomplete: 'off', maxlength: '100' })));
      }
      try {
        const r = await o.api('payoutOptions', { currency: cur });
        if (run !== state.run) return;
        pick.replaceChildren(mk('option', { value: '' }, state.kind === 'bank' ? 'Choose your bank' : 'Choose your network'), ...(r.options || []).map((b) => mk('option', { value: b.code }, b.name)));
      } catch (e) {
        if (run === state.run) { pick.replaceChildren(mk('option', { value: '' }, 'Not available')); note.textContent = e.message; }
      }
    }

    sel.addEventListener('change', () => { state.cur = sel.value; state.picked = true; build(); });
    if (window.SMC && SMC.onChange) SMC.onChange(() => { if (!state.picked && state.cfg) { const c = SMC.shown(); if (state.cfg.payoutCurrencies.includes(c) && c !== sel.value) { sel.value = c; state.cur = c; build(); } else updateNote(); } else updateNote(); });

    o.config.then((cfg) => {
      state.cfg = cfg;
      const list = (cfg.payoutCurrencies || ['NGN']);
      if (list.length < 2) return; // only Naira: nothing to show, the normal form stays
      sel.replaceChildren(...list.map((c) => mk('option', { value: c }, c + ' - ' + (WHERE[c] || c))));
      const want = window.SMC ? SMC.shown() : 'NGN';
      state.cur = list.includes(want) ? want : 'NGN';
      sel.value = state.cur;
      wrap.hidden = false;
      build();
    }).catch(() => {});

    return {
      currency: () => state.cur,
      foreign: () => state.cur !== 'NGN',
      refresh: updateNote,
      values: () => ({ payCurrency: state.cur, bankCode: read('bankCode'), operator: read('operator'), mobileNumber: read('mobileNumber'), accountNumber: read('accountNumber'), accountName: read('accountName') }),
      validate() {
        if (state.cur === 'NGN') return '';
        const v = this.values();
        if (state.kind === 'bank') { if (!v.bankCode) return 'Choose your bank.'; if (!/^\d{5,20}$/.test(v.accountNumber.replace(/\s/g, ''))) return 'Enter a valid account number.'; if (v.accountName.length < 2) return 'Enter the name on the bank account.'; return ''; }
        if (!v.operator) return 'Choose your mobile money network.';
        if (v.mobileNumber.replace(/\D/g, '').length < 8) return 'Enter the wallet number with the country code.';
        return '';
      },
    };
  }
  window.SCPayout = { attach };
})();
