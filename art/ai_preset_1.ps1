$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\studio\static\ai.js'
$lines = [System.IO.File]::ReadAllLines($f, [System.Text.Encoding]::UTF8)
$out = New-Object System.Collections.Generic.List[string]
$cssDone = $false
$presetDone = $false

for ($i = 0; $i -lt $lines.Count; $i++) {
  $line = $lines[$i]

  # 1) 在样式数组结尾前追加不透明面板 + 下拉样式
  if (-not $cssDone -and $line.Trim() -eq "].join('');") {
    $indent = '    '
    foreach ($css in @(
      ".sai-page{background:var(--panel-solid,#fdfcf9)!important;}",
      ".sai-page-head{background:var(--panel-solid,#fdfcf9);position:relative;z-index:3;box-shadow:0 1px 0 var(--line,rgba(35,43,51,.09));}",
      ".sai-win{background:var(--panel-solid,#fdfcf9);}",
      ".sai-head{background:var(--panel-solid,#fdfcf9);position:relative;z-index:3;}",
      ".sai-select{appearance:none;border:1px solid var(--line-strong,rgba(35,43,51,.17));border-radius:8px;",
      "background:var(--panel-solid,#fdfcf9);color:var(--text,#232b33);font-size:12px;padding:7px 26px 7px 9px;",
      "outline:none;font-family:inherit;cursor:pointer;width:100%;",
      "background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);",
      "background-position:calc(100% - 14px) 52%,calc(100% - 9px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;}",
      ".sai-select:focus{border-color:var(--accent,#3f8b86);}",
      ".sai-preset-hint{font-size:10.5px;color:var(--text-faint,#939ca7);margin-top:-2px;}"
    )) { $out.Add($indent + "'" + $css + "',") }
    $out.Add($line)
    $cssDone = $true
    continue
  }

  # 2) refs 之后插入模型预设
  if (-not $presetDone -and $line -eq '  var refs = {};') {
    $out.Add($line)
    $out.Add('')
    $out.Add('  // 常用模型预设：按厂商分组，选中后自动填接口地址和模型名')
    $out.Add('  var MODEL_PRESETS = [')
    foreach ($group in @(
      @{ name = 'DeepSeek'; base = 'https://api.deepseek.com/v1'; items = @(
        @('DeepSeek V3 对话', 'deepseek-chat'),
        @('DeepSeek 推理 R1', 'deepseek-reasoner')
      )},
      @{ name = 'Moonshot Kimi'; base = 'https://api.moonshot.cn/v1'; items = @(
        @('Kimi K2', 'kimi-k2-0711-preview'),
        @('Moonshot 8K', 'moonshot-v1-8k'),
        @('Moonshot 32K', 'moonshot-v1-32k'),
        @('Moonshot 128K', 'moonshot-v1-128k')
      )},
      @{ name = '通义千问（阿里）'; base = 'https://dashscope.aliyuncs.com/compatible-mode/v1'; items = @(
        @('Qwen Max', 'qwen-max'),
        @('Qwen Plus', 'qwen-plus'),
        @('Qwen Turbo', 'qwen-turbo'),
        @('Qwen 长文本', 'qwen-long')
      )},
      @{ name = '智谱 GLM'; base = 'https://open.bigmodel.cn/api/paas/v4'; items = @(
        @('GLM-4 Plus', 'glm-4-plus'),
        @('GLM-4 Air', 'glm-4-air'),
        @('GLM-4 Flash（免费）', 'glm-4-flash')
      )},
      @{ name = '字节豆包（火山方舟）'; base = 'https://ark.cn-beijing.volces.com/api/v3'; items = @(
        @('豆包 Pro 32K', 'doubao-pro-32k'),
        @('豆包 Lite', 'doubao-lite-32k')
      )},
      @{ name = 'OpenAI'; base = 'https://api.openai.com/v1'; items = @(
        @('GPT-4o', 'gpt-4o'),
        @('GPT-4o mini', 'gpt-4o-mini'),
        @('GPT-4.1', 'gpt-4.1'),
        @('GPT-4.1 mini', 'gpt-4.1-mini'),
        @('o3-mini', 'o3-mini'),
        @('o1', 'o1')
      )},
      @{ name = 'OpenRouter（聚合，含 Claude/Gemini/Grok）'; base = 'https://openrouter.ai/api/v1'; items = @(
        @('Claude 3.7 Sonnet', 'anthropic/claude-3.7-sonnet'),
        @('Claude 3.5 Sonnet', 'anthropic/claude-3.5-sonnet'),
        @('Claude 3.5 Haiku', 'anthropic/claude-3.5-haiku'),
        @('Gemini 2.0 Flash', 'google/gemini-2.0-flash-001'),
        @('Gemini 2.5 Pro', 'google/gemini-2.5-pro-preview'),
        @('Grok 2', 'x-ai/grok-2-1212'),
        @('Llama 3.3 70B', 'meta-llama/llama-3.3-70b-instruct'),
        @('GPT-4o（走 OpenRouter）', 'openai/gpt-4o')
      )},
      @{ name = 'xAI Grok'; base = 'https://api.x.ai/v1'; items = @(
        @('Grok Beta', 'grok-beta')
      )},
      @{ name = 'Mistral'; base = 'https://api.mistral.ai/v1'; items = @(
        @('Mistral Large', 'mistral-large-latest'),
        @('Mistral Small', 'mistral-small-latest')
      )},
      @{ name = 'Groq（速度快）'; base = 'https://api.groq.com/openai/v1'; items = @(
        @('Llama 3.3 70B', 'llama-3.3-70b-versatile'),
        @('Llama 3.1 8B', 'llama-3.1-8b-instant'),
        @('Mixtral 8x7B', 'mixtral-8x7b-32768')
      )},
      @{ name = '硅基流动 SiliconFlow'; base = 'https://api.siliconflow.cn/v1'; items = @(
        @('Qwen 2.5 72B', 'Qwen/Qwen2.5-72B-Instruct'),
        @('DeepSeek V3', 'deepseek-ai/DeepSeek-V3'),
        @('GLM-4 9B', 'THUDM/glm-4-9b-chat')
      )},
      @{ name = '本地 / 自建'; base = 'http://127.0.0.1:11434/v1'; items = @(
        @('Ollama Llama3', 'llama3'),
        @('Ollama Qwen2.5', 'qwen2.5'),
        @('LM Studio（默认）', 'local-model')
      )}
    )) {
      $out.Add('    { group: ' + "'" + $group.name + "'" + ', base: ' + "'" + $group.base + "'" + ', items: [')
      foreach ($item in $group.items) {
        $out.Add('      [' + "'" + $item[0] + "'" + ', ' + "'" + $item[1] + "'" + '],')
      }
      $out.Add('    ] },')
    }
    $out.Add('  ];')
    $out.Add('')
    $presetDone = $true
    continue
  }

  $out.Add($line)
}

[System.IO.File]::WriteAllLines($f, $out, (New-Object System.Text.UTF8Encoding $false))
"样式补丁: $cssDone   预设补丁: $presetDone"
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
