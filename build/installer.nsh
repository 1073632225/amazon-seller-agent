!include LogicLib.nsh

!macro customInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "是否同时安装 Ollama 本地 AI 运行环境？需要联网下载 Ollama；模型文件会在首次使用时另行下载。" IDYES installOllama IDNO doneOllama
  installOllama:
    DetailPrint "正在安装 Ollama 本地 AI 运行环境..."
    ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\install-ollama.ps1"' $0
    ${If} $0 != 0
      MessageBox MB_ICONEXCLAMATION|MB_OK "Ollama 自动安装未完成。你可以稍后打开软件，在 AI 助手页面点击“打开 Ollama 下载页面”手动安装。"
    ${EndIf}
  doneOllama:
!macroend
