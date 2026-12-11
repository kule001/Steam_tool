# 清理残留：把构建产物目录里仍被占用的文件、以及空壳目录，
# 全部安排为「系统重启后自动删除」。
# 用法：set SV_ROOT=<项目目录> 后执行本脚本
$ErrorActionPreference = 'Continue'

$Root = $env:SV_ROOT
if (-not $Root) { Write-Output 'no-root'; exit 1 }

Add-Type -Namespace Win32 -Name SVDel2 -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
public static extern bool MoveFileExW(string existingFileName, System.IntPtr newFileName, int dwFlags);
'@

$pattern = '^(out\d+|app-out\d*|app-tmp|portable|release|release-build|_stale-portable-build)$'
$dirs = Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match $pattern }

$scheduled = 0
foreach ($d in $dirs) {
  $files = Get-ChildItem -LiteralPath $d.FullName -Recurse -File -ErrorAction SilentlyContinue
  foreach ($f in $files) {
    if ([Win32.SVDel2]::MoveFileExW($f.FullName, [System.IntPtr]::Zero, 4)) { $scheduled++ }
  }
  # 空壳目录一并排掉（重启时文件已消失，目录才删得掉）
  $null = [Win32.SVDel2]::MoveFileExW($d.FullName, [System.IntPtr]::Zero, 4)
}
Write-Output ("scheduled=$scheduled dirs=" + $dirs.Count)
