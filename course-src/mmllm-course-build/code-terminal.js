(() => {
  'use strict';

  const pyodideBase = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
  const scoreFiles = ['score_pope.py', 'pope_mini_gold.jsonl', 'pope_mini_pred.jsonl'];

  function pythonWorker(base) {
    self.onmessage = async ({data}) => {
      try {
        importScripts(base + 'pyodide.js');
        const python = await loadPyodide({indexURL: base});
        python.setStdout({batched: value => self.postMessage({line: value})});
        python.setStderr({batched: value => self.postMessage({line: value})});
        for (const [filename, contents] of Object.entries(data.files)) {
          python.FS.writeFile(filename, contents);
        }
        if (data.argv) {
          python.globals.set('course_argv', python.toPy(data.argv));
          await python.runPythonAsync('import sys\nsys.argv = list(course_argv)');
        }
        await python.runPythonAsync(data.code);
        self.postMessage({done: true});
      } catch (error) {
        self.postMessage({error: error.message});
      }
    };
  }

  function button(text) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    return element;
  }

  function download(filename, contents) {
    const url = URL.createObjectURL(new Blob([contents], {type: 'text/plain;charset=utf-8'}));
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function courseFile(filename) {
    return document.getElementById('file-' + filename)?.textContent.trimStart() || '';
  }

  function mount(root) {
    root.querySelectorAll('.course-code:not([data-terminal-mounted])').forEach(setup);
  }

  function setup(wrapper) {
    wrapper.dataset.terminalMounted = '';
    const language = wrapper.dataset.language;
    const original = wrapper.querySelector('.flow').textContent;
    const scores = language === 'bash' && /^python\s+score_pope\.py\s/.test(original);
    const usesTorch = language === 'python' && /^(?:import|from)\s+torch\b/m.test(original);
    const browserPython = (language === 'python' && !usesTorch) || scores;
    const isData = language === 'json';
    const filename = language === 'python' ? 'course-example.py' : language === 'bash' ? 'course-example.sh' : 'course-data.json';
    const terminal = document.createElement('div');
    terminal.className = 'code-terminal';
    const tools = document.createElement('div');
    tools.className = 'ctrl resolution-modes';
    const message = document.createElement('p');
    message.className = 'wsub';
    message.setAttribute('role', 'status');
    const local = document.createElement('details');
    local.className = 'code-terminal-local';
    const localTitle = document.createElement('summary');
    localTitle.textContent = '本地运行步骤';
    local.append(localTitle);

    const copy = button('复制');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(original);
        message.textContent = '已复制';
      } catch {
        const value = document.createElement('textarea');
        value.value = original;
        terminal.append(value);
        value.select();
        if (document.execCommand('copy')) {
          value.remove();
          message.textContent = '已复制';
        } else {
          message.textContent = '已选中代码，可手动复制。';
        }
      }
    };
    const save = button('下载');
    save.onclick = () => download(filename, original);
    tools.append(copy, save);
    terminal.append(tools, message);
    wrapper.append(terminal);

    if (isData) {
      const check = button('验证 JSON');
      check.onclick = () => {
        try {
          JSON.parse(original);
          message.textContent = 'JSON 语法有效。';
        } catch (error) {
          message.textContent = 'JSON 解析失败，' + error.message;
        }
      };
      tools.prepend(check);
      return;
    }

    const command = document.createElement('pre');
    command.textContent = language === 'python'
      ? (usesTorch ? 'python -m pip install torch\n' : '') + 'python ' + filename
      : scores ? original : 'bash ' + filename;
    local.append(command);
    if (scores || language === 'bash') {
      const related = document.createElement('p');
      related.textContent = '从本讲「下载实验文件」处将相应脚本及样本放入当前目录。';
      local.insertBefore(related, command);
    }
    terminal.append(local);
    if (!browserPython) {
      message.textContent = usesTorch ? '需要本地 Python 和 PyTorch。' : '需要本地 Bash 和课程实验依赖。';
      return;
    }

    message.textContent = '浏览器内运行，首次加载 Python 环境需要联网。';
    const run = button('运行');
    const stop = button('停止');
    stop.hidden = true;
    const output = document.createElement('pre');
    output.className = 'code-terminal-output';
    output.setAttribute('role', 'log');
    output.setAttribute('aria-label', '终端输出');
    output.hidden = true;
    tools.prepend(run, stop);
    terminal.append(output);

    let worker;
    let timeout;
    let url;
    function finish(status) {
      worker?.terminate();
      worker = undefined;
      clearTimeout(timeout);
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      run.disabled = false;
      stop.hidden = true;
      message.textContent = status;
    }
    function appendLine(line) {
      if (output.textContent.length < 60000) output.textContent += line + '\n';
    }
    run.onclick = () => {
      run.disabled = true;
      stop.hidden = false;
      output.hidden = false;
      output.textContent = '';
      message.textContent = '正在加载 Python 并运行。';
      const files = scores ? Object.fromEntries(scoreFiles.map(name => [name, courseFile(name)])) : {};
      const job = scores
        ? {code: files['score_pope.py'], argv: original.trim().split(/\s+/).slice(1), files}
        : {code: original, files};
      const workerCode = '(' + pythonWorker.toString() + ')(' + JSON.stringify(pyodideBase) + ')';
      try {
        url = URL.createObjectURL(new Blob([workerCode], {type: 'text/javascript'}));
        worker = new Worker(url);
        worker.onmessage = ({data}) => {
          if (data.line !== undefined) appendLine(data.line);
          if (data.error) {
            appendLine(data.error);
            finish('运行失败。可通过本地运行步骤继续。');
          }
          if (data.done) finish('运行完成。');
        };
        worker.onerror = event => {
          appendLine(event.message);
          finish('无法启动浏览器 Python。可通过本地运行步骤继续。');
        };
        worker.postMessage(job);
        timeout = setTimeout(() => finish('运行超时。可通过本地运行步骤继续。'), 45000);
      } catch (error) {
        appendLine(error.message);
        finish('无法启动浏览器 Python。可通过本地运行步骤继续。');
      }
    };
    stop.onclick = () => finish('运行已停止。');
  }

  window.mountCourseTerminals = mount;
})();
