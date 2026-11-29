; The legacy wrapper uses the same Chromium profile. Never migrate a live cache.
!macro customInit
  domex_check_legacy:
    nsProcess::_FindProcess /NOUNLOAD "DOMEX Workspace.exe"
    Pop $0
    ${If} $0 == 0
      ${If} ${Silent}
        SetErrorLevel 2
        Quit
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Close the older DOMEX Workspace application before installing. Save unfinished work first. Your existing report data will be preserved. Then click Retry." IDRETRY domex_check_legacy
      SetErrorLevel 2
      Quit
    ${EndIf}
!macroend
