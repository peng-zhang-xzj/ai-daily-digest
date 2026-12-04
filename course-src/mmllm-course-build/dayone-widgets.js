(() => {
  "use strict";

  function buildSiglip(host) {
    host.innerHTML = `<div class="widget">
      <div class="wh">加一条干扰字幕，正例的分数会变吗？</div>
      <p class="wsub">教学例子，固定正例 logit 为 2。这里展示 CLIP 的图→文一行和若干 SigLIP 配对。</p>
      <div class="ctrl"><label for="sig-negatives">干扰字幕数</label>
        <input id="sig-negatives" type="range" min="1" max="63" step="1" value="2">
        <output for="sig-negatives">2</output></div>
      <div class="ctrl"><label for="sig-logit">每条干扰字幕 logit</label>
        <input id="sig-logit" type="range" min="-4" max="4" step="0.5" value="0">
        <output for="sig-logit">0</output></div>
      <div class="compare-bars">
        <div><label for="sig-clip">CLIP 正例 softmax</label><meter id="sig-clip" min="0" max="1"></meter><output></output></div>
        <div><label for="sig-pair">SigLIP 正例 sigmoid</label><meter id="sig-pair" min="0" max="1"></meter><output></output></div>
      </div>
      <div class="stat">
        <div><b data-stat="negLoss"></b><span>SigLIP 负例损失和</span></div>
        <div><b data-stat="prior"></b><span>近零相似度时建议的起始偏置估算</span></div>
      </div>
    </div>`;
    const negatives = host.querySelector('#sig-negatives');
    const logit = host.querySelector('#sig-logit');
    const draw = () => {
      const k = Number(negatives.value);
      const z = Number(logit.value);
      negatives.nextElementSibling.value = k;
      logit.nextElementSibling.value = z;
      const positiveExp = Math.exp(2);
      const scores = {
        clip: positiveExp / (positiveExp + k * Math.exp(z)),
        pair: positiveExp / (positiveExp + 1),
      };
      for (const [id, score] of Object.entries(scores)) {
        const meter = host.querySelector('#sig-' + id);
        meter.value = score;
        meter.nextElementSibling.value = score.toFixed(3);
      }
      host.querySelector('[data-stat="negLoss"]').textContent = (k * Math.log1p(Math.exp(z))).toFixed(3);
      host.querySelector('[data-stat="prior"]').textContent = (-Math.log(k) || 0).toFixed(2);
    };
    negatives.addEventListener('input', draw);
    logit.addEventListener('input', draw);
    draw();
  }

  function buildCourseResolution(host) {
    host.innerHTML = `<div class="widget">
      <div class="wh">同一张发票的三条分辨率路径</div>
      <p class="wsub">教学规则使用 14 像素 patch。改变原图尺寸，观察处理后内容、padding、切线和视觉长度。</p>
      <div class="ctrl resolution-modes" role="group" aria-label="图像处理路径">
        <button type="button" data-mode="fixed" aria-pressed="true">固定 336</button>
        <button type="button" data-mode="tiles" aria-pressed="false">AnyRes 切图</button>
        <button type="button" data-mode="native" aria-pressed="false">原生动态</button>
      </div>
      <div class="ctrl"><label for="res-width">原图宽度</label><input id="res-width" type="range" min="336" max="1008" step="28" value="672"><output></output></div>
      <div class="ctrl"><label for="res-height">原图高度</label><input id="res-height" type="range" min="336" max="1008" step="28" value="448"><output></output></div>
      <div class="ctrl"><label for="res-text">文本 token 数</label><input id="res-text" type="range" min="0" max="2000" step="50" value="300"><output></output></div>
      <div class="ctrl"><label for="res-probe">探针水平位置</label><input id="res-probe" type="range" min="5" max="95" step="1" value="45"><output></output></div>
      <label><input id="res-merge" type="checkbox"> 教学开关，视图内做 2×2 空间合并</label>
      <div class="resolution-views">
        <figure><div class="resolution-frame" data-view="input" role="img"></div><figcaption>视觉编码器输入</figcaption></figure>
        <figure data-thumbnail hidden><div class="resolution-frame" data-view="thumbnail" role="img"></div><figcaption>另一路全局缩略图</figcaption></figure>
      </div>
      <p class="wsub">白色为发票内容，周围为 padding。橙点为探针，切图时描边标出被读取的局部视图。</p>
      <div class="stat" aria-live="polite">
        <div><b data-stat="patches"></b><span>编码器累计 patch</span></div>
        <div><b data-stat="tokens"></b><span>进入 LLM 的视觉 token</span></div>
        <div><b data-stat="cost"></b><span>LLM 全序列长度平方项</span></div>
      </div>
      <p class="wsub" data-explanation></p>
    </div>`;
    const width = host.querySelector('#res-width');
    const height = host.querySelector('#res-height');
    const text = host.querySelector('#res-text');
    const probe = host.querySelector('#res-probe');
    const merge = host.querySelector('#res-merge');
    let mode = 'fixed';

    function drawFrame(frame, canvasW, canvasH, imageW, imageH, cols, rows, activeTile) {
      const x = (canvasW - imageW) / 2;
      const y = (canvasH - imageH) / 2;
      const percent = (value, size) => `${100 * value / size}%`;
      frame.style.aspectRatio = `${canvasW} / ${canvasH}`;
      frame.setAttribute('aria-label', `${canvasW}×${canvasH} 画布，${Math.round(imageW)}×${Math.round(imageH)} 内容，${rows} 行 ${cols} 列视图`);
      frame.innerHTML = `<div class="resolution-paper" style="left:${percent(x, canvasW)};top:${percent(y, canvasH)};width:${percent(imageW, canvasW)};height:${percent(imageH, canvasH)}">
        <b>发票</b><span>参考编号</span><span>金额 ¥123.45</span>
        <i style="left:${probe.value}%"></i>
      </div>`;
      if (activeTile) {
        const grid = document.createElement('div');
        grid.className = 'resolution-grid';
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            const tile = document.createElement('div');
            tile.classList.toggle('selected', row === activeTile.row && col === activeTile.col);
            grid.appendChild(tile);
          }
        }
        frame.appendChild(grid);
      }
    }

    function draw() {
      const w = Number(width.value);
      const h = Number(height.value);
      const textTokens = Number(text.value);
      const probeX = Number(probe.value);
      width.nextElementSibling.value = w + ' px';
      height.nextElementSibling.value = h + ' px';
      text.nextElementSibling.value = textTokens;
      probe.nextElementSibling.value = probeX + '%';

      const side = 336;
      const patchesPerSquare = (side / 14) ** 2;
      const scale = side / Math.max(w, h);
      const cols = Math.ceil(w / side);
      const rows = Math.ceil(h / side);
      const main = host.querySelector('[data-view="input"]');
      host.querySelector('[data-thumbnail]').hidden = mode !== 'tiles';
      let patches = patchesPerSquare;
      let explanation = `等比缩小到 ${Math.round(w * scale)}×${Math.round(h * scale)} 后填充为 336×336。12 px 小字约剩 ${(12 * scale).toFixed(1)} px。`;

      if (mode === 'fixed') {
        drawFrame(main, side, side, w * scale, h * scale, 1, 1);
      } else if (mode === 'tiles') {
        const canvasW = cols * side;
        const canvasH = rows * side;
        const activeTile = {
          col: Math.floor(((canvasW - w) / 2 + w * probeX / 100) / side),
          row: Math.floor(((canvasH - h) / 2 + h * 0.65) / side),
        };
        drawFrame(main, canvasW, canvasH, w, h, cols, rows, activeTile);
        drawFrame(host.querySelector('[data-view="thumbnail"]'), side, side, w * scale, h * scale, 1, 1);
        patches = (rows * cols + 1) * patchesPerSquare;
        explanation = `${rows} 行×${cols} 列局部视图加一张全局图，每张 576 patch。探针在第 ${activeTile.row + 1} 行第 ${activeTile.col + 1} 列局部图。估算保留 padding patch，省略行分隔 token。`;
      } else {
        drawFrame(main, w, h, w, h, 1, 1);
        patches = (w / 14) * (h / 14);
        explanation = `图像尺寸已对齐到 28 的倍数，在统一网格内得到 ${h / 14} 行×${w / 14} 列 patch。本例像素预算覆盖原图。`;
      }

      const visualTokens = patches / (merge.checked ? 4 : 1);
      const relativeCost = ((visualTokens + textTokens) / (576 + textTokens)) ** 2;
      host.querySelector('[data-stat="patches"]').textContent = patches.toLocaleString();
      host.querySelector('[data-stat="tokens"]').textContent = visualTokens.toLocaleString();
      host.querySelector('[data-stat="cost"]').textContent = relativeCost.toFixed(2) + '×';
      host.querySelector('[data-explanation]').textContent = explanation
        + ' 长度平方项以相同文本长度加 576 个视觉 token 为基线，用于比较 LLM prefill 的全局注意力长度。';
    }

    for (const control of [width, height, text, probe, merge]) {
      control.addEventListener('input', draw);
    }
    const modes = host.querySelectorAll('[data-mode]');
    for (const button of modes) {
      button.addEventListener('click', () => {
        mode = button.dataset.mode;
        merge.checked = mode === 'native';
        for (const item of modes) item.setAttribute('aria-pressed', String(item === button));
        draw();
      });
    }
    draw();
  }

  function buildVqTraining(host) {
    host.innerHTML = `<div class="widget">
      <div class="wh">移动 latent 看硬分配，更新码本看中心移动</div>
      <div class="ctrl"><label for="vq-position">探针 z 的横坐标</label>
        <input id="vq-position" type="range" min="0" max="2" step="0.01" value="0.99">
        <output for="vq-position"></output></div>
      <div class="vq-boundary" aria-hidden="true"><span>C₀</span><i></i><span>C₁</span></div>
      <p class="wsub" data-assignment aria-live="polite"></p>
      <div class="ctrl resolution-modes"><button type="button" data-update>更新码本（EMA）</button><button type="button" data-reset>重置</button></div>
      <p class="wsub" data-centers aria-live="polite"></p>
    </div>`;
    const position = host.querySelector('#vq-position');
    const latents = [[0.8, 0.6], [0.6, 0.2], [0.1, 0.9]];
    const decay = 0.5;
    let centers;
    let counts;
    let sums;
    let iteration;
    const distance = (a, b) => a.reduce((total, v, dim) => total + (v - b[dim]) ** 2, 0);
    function showPosition() {
      const x = Number(position.value);
      const index = x <= 1 ? 0 : 1;
      position.nextElementSibling.value = x.toFixed(2);
      host.querySelector('.vq-boundary i').style.left = (x / 2 * 100) + '%';
      host.querySelector('[data-assignment]').textContent = `固定码本 C₀=(0,0)、C₁=(2,0)。z=(${x.toFixed(2)},0) → ID ${index}，前向输出 (${index * 2},0)。STE 在反向时把解码器梯度直接传给 z。`;
    }
    function showCenters(batchCounts) {
      const coords = centers.map((center, i) => `C${i}=(${center.map(value => value.toFixed(4)).join(', ')})`).join('、');
      host.querySelector('[data-centers]').textContent = `EMA 示例，另用一组初始中心。已更新 ${iteration} 次，${coords}。`
        + (batchCounts ? `本批命中数为 [${batchCounts.join(', ')}]。` : '');
    }
    function update() {
      const batchCounts = [0, 0];
      const batchSums = [[0, 0], [0, 0]];
      for (const latent of latents) {
        const index = distance(latent, centers[0]) <= distance(latent, centers[1]) ? 0 : 1;
        batchCounts[index]++;
        latent.forEach((value, dim) => { batchSums[index][dim] += value; });
      }
      centers = centers.map((_, i) => {
        counts[i] = decay * counts[i] + (1 - decay) * batchCounts[i];
        sums[i] = sums[i].map((value, dim) => decay * value + (1 - decay) * batchSums[i][dim]);
        return sums[i].map(value => value / counts[i]);
      });
      iteration++;
      showCenters(batchCounts);
    }
    function reset() {
      centers = [[1, 0], [0, 1]];
      counts = [1, 1];
      sums = centers.map(center => center.slice());
      iteration = 0;
      position.value = 0.99;
      showPosition();
      showCenters();
    }
    position.addEventListener('input', showPosition);
    host.querySelector('[data-update]').addEventListener('click', update);
    host.querySelector('[data-reset]').addEventListener('click', reset);
    reset();
  }

  /* --- RoPE / M-RoPE --- */
  function buildCourseRope(host){
    const cssv = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    host.innerHTML=`<div class="widget"><div class="wh">🧭 RoPE / M-RoPE 旋转位置编码</div>
     <div class="wsub">位置决定旋转角度。这里固定 q 与 k 内容，通过移动它们验证相对位移如何进入点积。</div>
     <div class="ctrl"><label>模式</label><span class="seg" id="romode"><button data-v="rope" class="on">相对位置点积(文本 RoPE)</button><button data-v="mrope">M-RoPE 坐标(t,h,w)</button></span></div>
     <div id="ropeCtrls"></div>
     <canvas id="ropec" width="640" height="240"></canvas>
     <div class="wsub" id="ronote" style="margin-top:10px"></div></div>`;
    const cv=host.querySelector('#ropec'),ctx=cv.getContext('2d');
    const ctrls=host.querySelector('#ropeCtrls');
    let mode='rope', mk='image';
    const TH=0.4; // 单频(单位向量)便于看清 cos((n-m)θ)
    function dial(cx,cy,r,ang,col,lab){
      ctx.strokeStyle=cssv('--line');ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(cx,cy,r,0,7);ctx.stroke();
      ctx.strokeStyle=col;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+r*Math.cos(ang),cy-r*Math.sin(ang));ctx.stroke();
      ctx.fillStyle=col;ctx.beginPath();ctx.arc(cx+r*Math.cos(ang),cy-r*Math.sin(ang),4,0,7);ctx.fill();
      ctx.fillStyle=cssv('--mut');ctx.font='12px sans-serif';ctx.textAlign='center';ctx.fillText(lab,cx,cy+r+18);
    }
    function renderCtrls(){
      if(mode==='rope'){
        ctrls.innerHTML=`<div class="ctrl"><label for="rom">query 位置 m</label><input type="range" id="rom" min="0" max="24" step="1" value="6"><span class="pill" id="romv">6</span></div>
         <div class="ctrl"><label for="ron">key 位置 n</label><input type="range" id="ron" min="0" max="24" step="1" value="10"><span class="pill" id="ronv">10</span></div>
         <div class="ctrl resolution-modes"><button id="roshift" type="button">一起右移 3 格</button></div>`;
        const m=ctrls.querySelector('#rom'), n=ctrls.querySelector('#ron');
        m.oninput=draw;
        n.oninput=draw;
        ctrls.querySelector('#roshift').onclick=()=>{
          m.value=Number(m.value)+3;
          n.value=Number(n.value)+3;
          draw();
        };
      } else {
        ctrls.innerHTML=`<div class="ctrl"><label>内容类型</label><span class="seg" id="mkind"><button data-v="text">文本</button><button data-v="image" class="on">单图</button><button data-v="video">视频</button></span></div>
         <div class="ctrl"><label for="rom">序列索引</label><input type="range" id="rom" min="0" max="15" step="1" value="2"><span class="pill" id="romv">2</span></div>`;
        ctrls.querySelector('#rom').oninput=draw;
        ctrls.querySelectorAll('#mkind button').forEach(b=>{
          b.classList.toggle('on', b.dataset.v===mk);
          b.onclick=()=>{
            ctrls.querySelectorAll('#mkind button').forEach(x=>x.classList.toggle('on', x===b));
            mk=b.dataset.v;
            ctrls.querySelector('#rom').max={text:8,image:15,video:26}[mk];
            draw();
          };
        });
        ctrls.querySelector('#rom').max={text:8,image:15,video:26}[mk];
      }
    }
    function drawRope(){
      const m=+ctrls.querySelector('#rom').value, n=+ctrls.querySelector('#ron').value;
      ctrls.querySelector('#romv').textContent=m;ctrls.querySelector('#ronv').textContent=n;
      ctrls.querySelector('#roshift').disabled=Math.max(m,n)>21;
      ctx.clearRect(0,0,cv.width,cv.height);
      const d=n-m, dot=Math.cos(d*TH);
      // left: two dials
      dial(90,80,42,m*TH,cssv('--acc'),`R(mθ)q  m=${m}`);
      dial(210,80,42,n*TH,cssv('--acc2'),`R(nθ)k  n=${n}`);
      // right: cos((Δ)θ) curve over Δ
      const x0=330,x1=620,y0=30,y1=150,cy=(y0+y1)/2;
      ctx.strokeStyle=cssv('--line');ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x0,cy);ctx.lineTo(x1,cy);ctx.stroke();
      ctx.strokeStyle=cssv('--grn');ctx.lineWidth=2;ctx.beginPath();
      for(let dd=-24;dd<=24;dd++){const px=x0+((dd+24)/48)*(x1-x0);const py=cy-Math.cos(dd*TH)*((y1-y0)/2-4);if(dd===-24)ctx.moveTo(px,py);else ctx.lineTo(px,py);}
      ctx.stroke();
      const px=x0+((d+24)/48)*(x1-x0),py=cy-dot*((y1-y0)/2-4);
      ctx.fillStyle=cssv('--red');ctx.beginPath();ctx.arc(px,py,5,0,7);ctx.fill();
      ctx.fillStyle=cssv('--mut');ctx.font='12px sans-serif';ctx.textAlign='center';
      ctx.fillText('点积 q·k = cos(Δθ)  随相对位移 Δ=n−m',(x0+x1)/2,y1+22);
      host.querySelector('#ronote').innerHTML=`当前 m=${m}, n=${n} → <b>相对位移 Δ=n−m=${d}</b>,单频点积 <b>cos(Δθ)=${dot.toFixed(3)}</b>。<br>
        把 m、n <b>同时 +k</b>,Δ 不变时，固定内容向量的这一对维度给出相同点积。实际分数仍由 q/k 内容、其他维度与相对位置共同决定。<br>
        <b>别叫它「衰减曲线」</b>:单频时点积是<b>振荡</b>的(上图是 cos);多频叠加也不保证单调或必然近似衰减,结果取决于频率、q/k 内容与学习到的权重。圆盘是某一对维度的抽象可视化。`;
    }
    function grid(x0,y0,cell,rows,colsN,sel,colorFn){
      for(let r=0;r<rows;r++)for(let c=0;c<colsN;c++){
        ctx.fillStyle=colorFn(r,c);ctx.fillRect(x0+c*cell,y0+r*cell,cell-2,cell-2);
        if(sel&&sel.r===r&&sel.c===c){ctx.strokeStyle=cssv('--red');ctx.lineWidth=3;ctx.strokeRect(x0+c*cell,y0+r*cell,cell-2,cell-2);}
      }
    }
    function drawMrope(){
      const p=+ctrls.querySelector('#rom').value;ctrls.querySelector('#romv').textContent=p;
      ctx.clearRect(0,0,cv.width,cv.height);
      ctx.font='13px sans-serif';ctx.textAlign='left';
      let note='';
      if(mk==='text'){
        // 文本:一行 token,(t,h,w) 三者都=位置
        const n=9,cell=48,x0=40,y0=70;
        for(let i=0;i<n;i++){ctx.fillStyle=i===p?cssv('--acc'):cssv('--panel2');ctx.fillRect(x0+i*cell,y0,cell-4,cell-4);
          ctx.fillStyle=cssv('--mut');ctx.textAlign='center';ctx.fillText(i,x0+i*cell+(cell-4)/2,y0+cell+12);}
        ctx.fillStyle=cssv('--ink');ctx.textAlign='left';ctx.fillText(`文本 token #${p} → (t,h,w) = (${p}, ${p}, ${p})  三分量相同`,40,40);
        note=`<b>文本</b>:M-RoPE 退化成普通 RoPE——三个分量 (t,h,w) 取同一个序号。拖动位置,三者一起变。`;
      } else if(mk==='image'){
        const rows=4,cols=4,cell=32,x0=60,y0=60;const r=Math.floor(p/cols)%rows,c=p%cols;
        grid(x0,y0,cell,rows,cols,{r,c},(rr,cc)=>(rr===r&&cc===c)?cssv('--acc'):cssv('--panel2'));
        ctx.fillStyle=cssv('--ink');ctx.fillText(`单图网格 (h=${r}, w=${c}) → (t,h,w) = (0, ${r}, ${c})`,x0,40);
        ctx.fillStyle=cssv('--mut');ctx.fillText('横移只改 w,竖移只改 h,t 固定=0',x0,y0+rows*cell+24);
        note=`<b>单图</b>:时间分量 <b>t 固定=0</b>;每个语言侧视觉位置使用 2D 网格坐标 (h,w)。<b>水平移动只改变 w、垂直移动只改变 h</b>——这正是 M-RoPE 表达二维位置的方式。`;
      } else {
        const frames=3, cols=3, rows=3, cell=31, gap=26, y0=70;
        const perFrame=rows*cols, frame=Math.floor(p/perFrame);
        const r=Math.floor((p%perFrame)/cols), c=p%cols;
        for(let f=0;f<frames;f++){
          const x0=40+f*(cols*cell+gap);
          grid(x0,y0,cell,rows,cols,f===frame?{r,c}:null,(rr,cc)=>
            f===frame&&rr===r&&cc===c?cssv('--acc'):cssv('--panel2'));
          ctx.fillStyle=cssv('--mut');
          ctx.textAlign='center';
          ctx.fillText('t='+f,x0+cols*cell/2,y0-10);
        }
        ctx.fillStyle=cssv('--ink');
        ctx.textAlign='left';
        ctx.fillText(`视频序列索引 ${p} → (t,h,w) = (${frame}, ${r}, ${c})`,40,40);
        note='同一 (h,w) 的位置每跨一个时间组，序列索引加 9，局部 t 加 1。Qwen2.5-VL 在实际模型中按时间间隔换算位置。';
      }
      host.querySelector('#ronote').innerHTML=note+`<br>可检查性:三态下,只有对应维度随位置变化,其余维度保持约定值。`;
    }
    function draw(){ if(mode==='rope')drawRope(); else drawMrope(); }
    host.querySelectorAll('#romode button').forEach(b=>b.onclick=()=>{host.querySelectorAll('#romode button').forEach(x=>x.classList.remove('on'));b.classList.add('on');mode=b.dataset.v;renderCtrls();draw();});
    renderCtrls();
    draw();
    new MutationObserver(draw).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }

  Object.assign(window.COURSE_WIDGETS ??= {}, {
    siglip: buildSiglip,
    respaths: buildCourseResolution,
    ropetutor: buildCourseRope,
    vqtrain: buildVqTraining,
  });
})();
