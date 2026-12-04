/* DayTwo interactive widgets for L3 — register into window.COURSE_WIDGETS.
   qformer: click a query; it REALLY computes QKᵀ/√d -> softmax -> ΣwV over toy K/V (teaching construct).
   flamingo: toggle BLIP-2 (visual prefix) vs Flamingo (gated cross-attn + gated FFN, tanh(g) gate). */
(() => {
  const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  // ---- Q-Former: queries really read vision features via QKᵀ/√d softmax ----
  function buildQFormer(host) {
    const R = 6, C = 6, D = 4;
    const LBL = ['狗', '飞盘', '天', '草'];                 // 4 toy content dims
    function base(r, c) {
      if (r <= 2 && c <= 1) return '#9c6a3c';              // dog (upper-left)
      if (r >= 4 && c >= 4) return '#d9513b';              // red frisbee (bottom-right)
      if (r <= 1) return '#cfe0ef';                        // sky
      if (r >= 4) return '#79ad63';                        // grass
      return '#b9cebe';                                    // mid ground
    }
    function key(r, c) {                                    // toy K/V per patch (content, 4-dim)
      if (r <= 2 && c <= 1) return [1, 0, 0, 0];
      if (r >= 4 && c >= 4) return [0, 1, 0, 0];
      if (r <= 1) return [0, 0, 1, 0];
      if (r >= 4) return [0, 0, 0, 1];
      return [0, 0, 0.35, 0.35];
    }
    const keys = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) keys.push(key(r, c));
    const Q = [                                            // query 幅度=4 使 softmax 够尖锐(学到的 query 自带尺度)
      { name: '狗', q: [4, 0, 0, 0] },
      { name: '红色飞盘', q: [0, 4, 0, 0] },
      { name: '天空', q: [0, 0, 4, 0] },
      { name: '草地', q: [0, 0, 0, 4] },
      { name: '整体(均匀 query)', q: [1, 1, 1, 1] },
    ];
    host.innerHTML = `<div class="widget"><div class="wh">🧲 Q-Former:点一个 query,它真的算一次 cross-attention</div>
      <div class="wsub">BLIP-2 典型 Q-Former:<b>32 个可学习 query × 768 维</b>,每隔一个 block 做一次 cross-attention 读取冻结视觉特征,压成固定 32 条喂 LLM。下面是<b>教学构造</b>:给 36 个 patch 各一个 4 维玩具 K/V(维度=狗/飞盘/天/草),点 query 后<b>真算</b> QKᵀ/√d → softmax → ΣwᵢVᵢ(演示 5 个 query)。</div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start">
        <div><div id="qfgrid" style="display:grid;grid-template-columns:repeat(${C},28px);grid-template-rows:repeat(${R},28px);gap:2px"></div>
          <div class="wsub" style="text-align:center;margin-top:4px">视觉 patch(深浅=softmax 权重)</div></div>
        <div style="flex:1;min-width:200px">
          <div class="wsub" style="margin-bottom:6px">选择 query:</div>
          <div id="qfbtns" style="display:flex;flex-wrap:wrap;gap:6px"></div>
          <div class="card" style="margin-top:12px">
            <div class="wh" id="qfinfo"></div>
            <div class="flow" id="qfvec" style="white-space:pre-wrap;margin:8px 0"></div>
            <div class="wsub" id="qfsum"></div>
          </div>
        </div>
      </div>
      <div class="key" style="margin-top:12px"><b>关键</b>:不同 query 读向不同 patch、抽取不同内容;权重来自真实 softmax(<b>和恒为 1</b>),输出条数 = <b>query 数量(固定 32)</b>,与 patch 数无关。query 的"读什么"不是预设的,是训练目标学出来的。<br><b>ITC 图文相似度</b>:取 32 个 query 各自与文本 [CLS] 相似度的<b>最大值</b>(不是平均)。</div>
    </div>`;
    const grid = host.querySelector('#qfgrid'), cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const d = document.createElement('div');
      d.style.cssText = `position:relative;background:${base(r, c)};border-radius:3px`;
      const ov = document.createElement('div');
      ov.style.cssText = 'position:absolute;inset:0;border-radius:3px;background:' + cssv('--acc') + ';opacity:0';
      d.appendChild(ov); grid.appendChild(d); cells.push(ov);
    }
    const btns = host.querySelector('#qfbtns');
    function select(i) {
      const q = Q[i].q, sd = Math.sqrt(D);
      const scores = keys.map(k => k.reduce((s, v, d) => s + v * q[d], 0) / sd);
      const m = Math.max(...scores), ex = scores.map(s => Math.exp(s - m)), Z = ex.reduce((a, b) => a + b, 0);
      const w = ex.map(e => e / Z);                        // softmax, Σ=1
      const ctx = [0, 0, 0, 0]; w.forEach((wi, k) => keys[k].forEach((v, d) => ctx[d] += wi * v));
      const maxw = Math.max(...w);
      cells.forEach((ov, k) => ov.style.opacity = (0.08 + 0.9 * w[k] / maxw).toFixed(3));
      host.querySelector('#qfinfo').textContent = `query「${Q[i].name}」· 对 36 个 patch 做 softmax`;
      host.querySelector('#qfvec').textContent = '读出 ΣwᵢVᵢ = [ ' + ctx.map((x, d) => LBL[d] + ' ' + x.toFixed(2)).join(' , ') + ' ]';
      host.querySelector('#qfsum').textContent = 'Σ 权重 = ' + w.reduce((a, b) => a + b, 0).toFixed(3) + '(softmax 保证 = 1);读出向量是 36 个 value 的加权平均';
      btns.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === i));
    }
    Q.forEach((q, i) => { const b = document.createElement('button'); b.className = 'qf-btn'; b.textContent = q.name; b.onclick = () => select(i); btns.appendChild(b); });
    select(0);
    new MutationObserver(() => cells.forEach(ov => ov.style.background = cssv('--acc')))
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // ---- Flamingo vs BLIP-2 ----
  function buildFlamingo(host) {
    const LAYERS = 6;
    host.innerHTML = `<div class="widget"><div class="wh">🔀 Flamingo vs BLIP-2:视觉信息在语言模型的哪里进入</div>
      <div class="wsub">两者都压缩视觉,但进入 LLM 的方式不同。切换看区别;Flamingo 模式拖门控(显示 tanh(g),单滑块同时演示 gated x-attn 与 gated FFN 两个独立门)。</div>
      <div class="ctrl"><label>模式</label><span class="seg" id="flmode"><button data-v="blip2" class="on">BLIP-2(前缀)</button><button data-v="flamingo">Flamingo(层内门控)</button></span></div>
      <div class="ctrl" id="flgate" style="display:none"><label>门控原始值 g</label><input type="range" id="flg" min="0" max="3" step="0.1" value="0"><span class="pill" id="flgv"></span></div>
      <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:8px">
        <div id="flstack" style="display:flex;flex-direction:column-reverse;gap:6px"></div>
        <div class="card" style="flex:1;min-width:200px"><div class="wh" id="flt"></div><div class="wsub" id="fln"></div></div>
      </div>
    </div>`;
    let mode = 'blip2';
    const stack = host.querySelector('#flstack');
    function render() {
      const graw = +host.querySelector('#flg').value, g = Math.tanh(graw);
      host.querySelector('#flgv').textContent = 'tanh(' + graw.toFixed(1) + ') = ' + g.toFixed(2);
      host.querySelector('#flgate').style.display = mode === 'flamingo' ? '' : 'none';
      stack.innerHTML = '';
      const input = document.createElement('div');
      input.style.cssText = 'display:flex;gap:6px;align-items:center';
      input.innerHTML = `<div style="background:var(--panel2);border:1px solid var(--line);border-radius:7px;padding:5px 10px;font-size:12px">文本 token</div>` +
        (mode === 'blip2' ? `<div style="background:var(--acc);color:#fff;border-radius:7px;padding:5px 10px;font-size:12px">+ 视觉前缀(Q-Former 32 token)</div>` : '');
      stack.appendChild(input);
      for (let i = 0; i < LAYERS; i++) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:6px;align-items:center';
        row.innerHTML = `<div style="background:var(--panel);border:1px solid var(--line);border-radius:7px;padding:6px 14px;font-size:12px;min-width:92px;text-align:center">LLM 层 ${i + 1}</div>`;
        if (mode === 'flamingo' && (i === 1 || i === 3)) {
          const op = (0.12 + 0.88 * g).toFixed(2);          // branch strength reflects tanh(g)
          ['gated x-attn', 'gated FFN'].forEach(lbl => {
            const chip = document.createElement('div');
            chip.style.cssText = `background:var(--acc2);color:#fff;border-radius:7px;padding:6px 9px;font-size:11.5px;opacity:${op}`;
            chip.textContent = lbl + ' ·tanh(g)';
            row.appendChild(chip);
          });
        }
        stack.appendChild(row);
      }
      if (mode === 'blip2') {
        host.querySelector('#flt').textContent = 'BLIP-2:视觉只在输入端进入';
        host.querySelector('#fln').innerHTML = 'Q-Former 把视觉压成固定 32 个 token,作为<b>前缀</b>拼在文本前,只在<b>输入层</b>进入;之后各 LLM 层照常处理这条序列。';
      } else {
        host.querySelector('#flt').textContent = 'Flamingo:视觉在多层被反复读取';
        host.querySelector('#fln').innerHTML = `Perceiver Resampler 先把变长视觉特征重采样成 <b>64 个 latent</b>(K/V = 视觉特征与当前 latent 拼接)。随后在若干 LLM 层插入 <b>gated cross-attention + gated FFN</b>,各带一个<b>零初始化的 tanh 门</b>:分支贡献 = <b>tanh(g)</b> 乘残差。g=0 时 tanh(g)=0(视觉分支≈0,保留原语言行为),训练中 g 增大、门开大。原版每段文本直接读<b>最近一张前置图</b>,更早的图经文本自注意力间接影响。当前 tanh(g)=${g.toFixed(2)}。`;
      }
    }
    host.querySelectorAll('#flmode button').forEach(b => b.onclick = () => {
      host.querySelectorAll('#flmode button').forEach(x => x.classList.remove('on')); b.classList.add('on');
      mode = b.dataset.v; render();
    });
    host.querySelector('#flg').oninput = render;
    render();
  }

  Object.assign(window.COURSE_WIDGETS ??= {}, { qformer: buildQFormer, flamingo: buildFlamingo });
})();
