$ErrorActionPreference = 'Stop'
$tf = 'D:\DSH\work\art\studio-probe\wb-test.js'
$t = [System.IO.File]::ReadAllText($tf, [System.Text.Encoding]::UTF8)
if ($t -notmatch '点击片段') {
  $addition = @'
  // 回到控制台，点第一个片段 → 应关闭工台并定位到插件
  await ev("(Array.prototype.find.call(document.querySelectorAll('.ws-tab'), function(n){return n.getAttribute('data-tab')==='console';})).click()");
  await sleep(1500);
  console.log('点击片段');
  await ev("var c=document.querySelector('.cn-clip'); if(c){c.click();}");
  await sleep(1800);
  console.log('工台已关闭:', await ev("!document.querySelector('.ws-overlay.is-open')"));
  console.log('定位结果:', await ev("(document.querySelector('.module-section.is-flash')||{}).id || '(未定位)'"));
  console.log('当前 hash:', await ev("location.hash"));
  await shot('04-after-jump');

'@
  $t = $t.Replace("  console.log('JS 异常:'", $addition + "  console.log('JS 异常:'")
  [System.IO.File]::WriteAllText($tf, $t, (New-Object System.Text.UTF8Encoding $false))
  "测试脚本已扩展"
} else {
  "测试脚本已包含跳转测试"
}
& 'D:\IT\nodejs\node.exe' --check $tf 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
