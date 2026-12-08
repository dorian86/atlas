; Ajouts à l'installateur NSIS d'Atlas (inclus automatiquement par electron-builder).
;
; L'installateur garde une copie de lui-même dans %LOCALAPPDATA%\atlas-updater\installer.exe (≈ 150 Mo) :
; c'est la base des mises à jour différentielles. Atlas range ses mises à jour dans son dossier de données
; (AtlasData, à côté du dossier d'installation) : la copie y est déplacée pour ne rien laisser sur le disque système.
!macro customInstall
  IfFileExists "$LOCALAPPDATA\atlas-updater\installer.exe" 0 atlas_store_done
    IfFileExists "$INSTDIR\..\AtlasData\*.*" 0 atlas_store_drop
      CreateDirectory "$INSTDIR\..\AtlasData\mises-a-jour\atlas-updater"
      Delete "$INSTDIR\..\AtlasData\mises-a-jour\atlas-updater\installer.exe"
      CopyFiles /SILENT "$LOCALAPPDATA\atlas-updater\installer.exe" "$INSTDIR\..\AtlasData\mises-a-jour\atlas-updater\installer.exe"
    atlas_store_drop:
    Delete "$LOCALAPPDATA\atlas-updater\installer.exe"
    RMDir "$LOCALAPPDATA\atlas-updater"
  atlas_store_done:
!macroend
