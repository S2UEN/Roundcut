Unicode true
RequestExecutionLevel user
SetCompressor /SOLID zlib
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"

!define ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\local.roundcut.desktop"
!define WEBVIEW "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
Name "Roundcut"
OutFile "${OUTPUT}"
VIProductVersion "${FILEVERSION}"
VIAddVersionKey "ProductName" "Roundcut"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Roundcut setup"
VIAddVersionKey "LegalCopyright" "Roundcut contributors"

!define MUI_WELCOMEPAGE_TEXT "Install Roundcut ${VERSION} for your Windows account.$\r$\n$\r$\nClose Roundcut before continuing. Saved highlights, settings and recordings stay in place.$\r$\n$\r$\nThe app requires Microsoft Edge WebView2 Runtime. You can set up FFmpeg inside Roundcut."
!insertmacro MUI_PAGE_WELCOME
!define MUI_COMPONENTSPAGE_TEXT_TOP "Choose shortcuts for this account. Roundcut installs in $LOCALAPPDATA\Programs\Roundcut."
!define MUI_COMPONENTSPAGE_NODESC
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Roundcut.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Restrict installation to one per-user directory, even with a /D override.
; Smoke builds replace both shell folders and never write to the registry.
Var Programs
Var DesktopLink
!macro Paths
  SetShellVarContext current
  !ifdef ISOLATED_TEST
    StrCpy $INSTDIR "${ISOLATED_TEST}\isolated-app"
    StrCpy $Programs "$INSTDIR\menu"
    StrCpy $DesktopLink "$INSTDIR\Desktop.lnk"
  !else
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Roundcut"
    StrCpy $Programs "$SMPROGRAMS\Roundcut"
    StrCpy $DesktopLink "$DESKTOP\Roundcut.lnk"
  !endif
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Roundcut requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  !insertmacro Paths
  ; Do not merge with a portable installation or replace an unrelated file.
  IfFileExists "$INSTDIR\.roundcut-install" ready
  IfFileExists "$INSTDIR\*.*" 0 ready
    MessageBox MB_OK|MB_ICONSTOP "The folder $INSTDIR is already in use. Move it before installing Roundcut." /SD IDOK
    Abort
  ready:
  !ifndef ISOLATED_TEST
    ReadRegStr $0 HKLM "${WEBVIEW}" "pv"
    StrCmp $0 "" 0 done
    ReadRegStr $0 HKCU "${WEBVIEW}" "pv"
    StrCmp $0 "" 0 done
    MessageBox MB_YESNO|MB_ICONQUESTION "WebView2 was not detected. Open Microsoft's download page and exit setup? Choose No to continue if you already have WebView2." /SD IDNO IDNO done
    ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/"
    Abort
    done:
  !endif
FunctionEnd

Section "Roundcut and Start menu shortcut" core
  SectionIn RO
  SetOutPath "$INSTDIR"
  ; Fail before writing any files if the installed app is still running.
  IfFileExists "$INSTDIR\Roundcut.exe" 0 install
    ClearErrors
    FileOpen $0 "$INSTDIR\Roundcut.exe" a
    IfErrors busy
    FileClose $0
    Goto install
  busy:
    MessageBox MB_OK|MB_ICONSTOP "Close Roundcut and run setup again." /SD IDOK
    Abort
  install:
  FileOpen $0 "$INSTDIR\.roundcut-install" w
  IfErrors failed
  FileWrite $0 "${VERSION}"
  FileClose $0
  File "/oname=Roundcut.exe" "${APP}"
  File "/oname=WebView2Loader.dll" "${LOADER}"
  File "/oname=LICENSE" "${LICENSE}"
  File "/oname=THIRD-PARTY.txt" "${NOTICES}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$Programs"
  CreateShortcut "$Programs\Roundcut.lnk" "$INSTDIR\Roundcut.exe"
  IfErrors failed
  !ifndef ISOLATED_TEST
    WriteRegStr HKCU "${ARP}" "DisplayName" "Roundcut"
    WriteRegStr HKCU "${ARP}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${ARP}" "Publisher" "S2UEN"
    WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ARP}" "DisplayIcon" "$INSTDIR\Roundcut.exe"
    WriteRegStr HKCU "${ARP}" "URLInfoAbout" "https://github.com/S2UEN/Roundcut"
    WriteRegStr HKCU "${ARP}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
    WriteRegStr HKCU "${ARP}" "QuietUninstallString" '$\"$INSTDIR\Uninstall.exe$\" /S'
    WriteRegDWORD HKCU "${ARP}" "NoModify" 1
    WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
    IfErrors failed
  !endif
  Goto done
  failed:
    MessageBox MB_OK|MB_ICONSTOP "Setup could not finish. Check permissions and run setup again." /SD IDOK
    Abort
  done:
SectionEnd

!ifdef ISOLATED_TEST
Section "Desktop shortcut"
!else
Section /o "Desktop shortcut"
!endif
  IfFileExists "$DesktopLink" done
  CreateShortcut "$DesktopLink" "$INSTDIR\Roundcut.exe"
  IfErrors done
  FileOpen $0 "$INSTDIR\.roundcut-desktop" w
  FileClose $0
  done:
SectionEnd

Section "Uninstall"
  !insertmacro Paths
  IfFileExists "$INSTDIR\.roundcut-install" 0 done
  ClearErrors
  Delete "$INSTDIR\Roundcut.exe"
  IfErrors 0 remove
    MessageBox MB_OK|MB_ICONSTOP "Close Roundcut and run uninstall again." /SD IDOK
    Abort
  remove:
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD-PARTY.txt"
  Delete "$Programs\Roundcut.lnk"
  RMDir "$Programs"
  IfFileExists "$INSTDIR\.roundcut-desktop" 0 skipDesktop
    Delete "$DesktopLink"
    Delete "$INSTDIR\.roundcut-desktop"
  skipDesktop:
  !ifndef ISOLATED_TEST
    DeleteRegKey HKCU "${ARP}"
  !endif
  Delete "$INSTDIR\.roundcut-install"
  Delete "$INSTDIR\Uninstall.exe"
  ; Leave app data, managed tools, hand-added files and recordings alone.
  SetOutPath "$TEMP"
  RMDir "$INSTDIR"
  done:
SectionEnd
