/* DayTwo interactive widgets for L3 — register into window.COURSE_WIDGETS.
   qformer: click a query, see which vision patches it reads and what it extracts.
   flamingo: toggle BLIP-2 (visual prefix) vs Flamingo (gated cross-attention in LM layers). */
(() => {
  const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const esc = s => String(s).replace(/</g, '&lt;');

  // ---- Q-Former: queries read vision features ----
  function buildQFormer(host) {
    const R = 6, C = 6;
    // illustrative scene (fixed colors = "the image"); chrome/text use theme vars
    function base(r, c) {
      if (r <= 1) return '#cfe0ef';                 // sky
      if (r <= 2 && c <= 1) return '#9c6a3c';       // dog (upper-left)
      if (r >= 4) return '#79ad63';                 // grass
      return '#b9cebe';                             // mid ground
    }
    const Q = [
      { cr: 1, cc: 1, s: 1.0, info: '狗的头部 / 五官', note: '聚焦左上主体细节' },
      { cr: 2, cc: 1, s: 1.0, info: '狗的身体与姿态', note: '相邻 query 读到主体另一部分' },
      { cr: 4.5, cc: 4.5, s: 0.9, info: '右下的红色飞盘(小物体)', note: '小物体——压得太狠最先丢' },
      { cr: 5, cc: 2, s: 1.2, info: '草地背景纹理', note: '读取背景' },
      { cr: 0, cc: 3, s: 1.2, info: '天空背景', note: '读取顶部背景' },
      { cr: 2.5, cc: 2.5, s: 3.2, info: '整体场景布局', note: '注意力分散,给出全局概览' },
    ];
    host.innerHTML = `<div class="widget"><div class="wh">🧲 Q-Former:点一个 query,看它从视觉特征里读什么</div>
      <div class="wsub">BLIP-2 典型 Q-Former:<b>32 个可学习 query × 768 维</b>,每隔一个 block 插入一次 cross-attention 读取冻结视觉特征,互补地抽取信息,再压成固定 32 条喂给 LLM。下面用 6×6=36 个视觉 patch、<b>演示 6 个 query</b>(颜色深浅 = 该 query 对每个 patch 的注意力权重)。</div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start">
        <div><div id="qfgrid" style="display:grid;grid-template-columns:repeat(${C},28px);grid-template-rows:repeat(${R},28px);gap:2px"></div>
          <div class="wsub" style="text-align:center;margin-top:4px">视觉特征(patch 网格)</div></div>
        <div style="flex:1;min-width:180px">
          <div class="wsub" style="margin-bottom:6px">选择 query:</div>
          <div id="qfbtns" style="display:flex;flex-wrap:wrap;gap:6px"></div>
          <div class="card" style="margin-top:12px">
            <div class="wh" id="qfinfo"></div>
            <div class="wsub" id="qfnote"></div>
          </div>
        </div>
      </div>
      <div class="key" style="margin-top:12px"><b>关键</b>:不同 query 读向不同区域、抽取不同信息;输出条数 = <b>query 数量(固定 32)</b>,与 patch 数无关——这就是 Q-Former 把任意长视觉序列压成固定少量 token 的方式。query 的"读什么"不是预设的,是训练目标学出来的。<br><b>ITC 图文相似度</b>:取 32 个 query 各自与文本 [CLS] 相似度的<b>最大值</b>(不是平均),让最匹配的那个 query 说话。</div>
    </div>`;
    const grid = host.querySelector('#qfgrid');
    const cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const d = document.createElement('div');
      d.style.cssText = `position:relative;background:${base(r, c)};border-radius:3px`;
      const ov = document.createElement('div');
      ov.style.cssText = 'position:absolute;inset:0;border-radius:3px;background:' + cssv('--acc') + ';opacity:0';
      d.appendChild(ov);
      grid.appendChild(d);
      cells.push(ov);
    }
    const btns = host.querySelector('#qfbtns');
    function select(i) {
      const q = Q[i];
      let max = 0; const w = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const e = Math.exp(-(((r - q.cr) ** 2 + (c - q.cc) ** 2) / (2 * q.s * q.s)));
        w.push(e); if (e > max) max = e;
      }
      cells.forEach((ov, k) => { ov.style.opacity = (0.15 + 0.8 * w[k] / max).toFixed(3); });
      host.querySelector('#qfinfo').textContent = `Q${i + 1} 读取 → 抽取:${q.info}`;
      host.querySelector('#qfnote').textContent = q.note;
      btns.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === i));
    }
    Q.forEach((q, i) => {
      const b = document.createElement('button');
      b.className = 'qf-btn'; b.textContent = 'Q' + (i + 1);
      b.onclick = () => select(i);
      btns.appendChild(b);
    });
    select(0);
    new MutationObserver(() => { cells.forEach(ov => { ov.style.background = cssv('--acc'); }); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // ---- Flamingo vs BLIP-2: where visual info enters the language model ----
  function buildFlamingo(host) {
    const LAYERS = 6;
    host.innerHTML = `<div class="widget"><div class="wh">🔀 Flamingo vs BLIP-2:视觉信息在语言模型的哪里进入</div>
      <div class="wsub">两者都压缩视觉,但进入 LLM 的方式不同。切换看区别;Flamingo 模式可拖门控 g。</div>
      <div class="ctrl"><label>模式</label><span class="seg" id="flmode"><button data-v="blip2" class="on">BLIP-2(前缀)</button><button data-v="flamingo">Flamingo(层内门控)</button></span></div>
      <div class="ctrl" id="flgate" style="display:none"><label>门控 g</label><input type="range" id="flg" min="0" max="1" step="0.05" value="0"><span class="pill" id="flgv">0.00</span></div>
      <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:8px">
        <div id="flstack" style="display:flex;flex-direction:column-reverse;gap:6px"></div>
        <div class="card" style="flex:1;min-width:200px"><div class="wh" id="flt"></div><div class="wsub" id="fln"></div></div>
      </div>
    </div>`;
    let mode = 'blip2';
    const stack = host.querySelector('#flstack');
    function render() {
      const g = +host.querySelector('#flg').value;
      host.querySelector('#flgv').textContent = g.toFixed(2);
      host.querySelector('#flgate').style.display = mode === 'flamingo' ? '' : 'none';
      stack.innerHTML = '';
      // input row (visual entry for BLIP-2)
      const input = document.createElement('div');
      input.style.cssText = 'display:flex;gap:6px;align-items:center';
      input.innerHTML = `<div style="background:var(--panel2);border:1px solid var(--line);border-radius:7px;padding:5px 10px;font-size:12px">文本 token</div>` +
        (mode === 'blip2' ? `<div style="background:var(--acc);color:#fff;border-radius:7px;padding:5px 10px;font-size:12px">+ 视觉前缀(Q-Former 32 token)</div>` : '');
      stack.appendChild(input);
      for (let i = 0; i < LAYERS; i++) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:6px;align-items:center';
        row.innerHTML = `<div style="background:var(--panel);border:1px solid var(--line);border-radius:7px;padding:6px 14px;font-size:12px;min-width:92px;text-align:center">LLM 层 ${i + 1}</div>`;
        // Flamingo inserts gated cross-attn between some layers
        if (mode === 'flamingo' && (i === 1 || i === 3)) {
          const op = (0.2 + 0.8 * g).toFixed(2);
          ['gated x-attn', 'gated FFN'].forEach(lbl => {
            const chip = document.createElement('div');
            chip.style.cssText = `background:var(--acc2);color:#fff;border-radius:7px;padding:6px 9px;font-size:11.5px;opacity:${op}`;
            chip.textContent = lbl + ' ·g';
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
        host.querySelector('#fln').innerHTML = `Perceiver Resampler 先把变长视觉特征重采样成 <b>64 个 latent</b>(K/V 为视觉特征与当前 latent 拼接)。随后在若干 LLM 层插入 <b>gated cross-attention + gated FFN</b>,各带一个<b>零初始化的 tanh 门 g</b>:语言 hidden 作 Q、视觉 latent 作 K/V。g 从 0 开始(视觉分支贡献≈0,保留原语言行为),训练中逐渐变大。原版每段文本直接跨注意力读<b>最近一张前置图</b>,更早的图像经文本自注意力间接影响。当前 g=${g.toFixed(2)}。`;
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
