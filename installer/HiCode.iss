#ifndef MyAppVersion
  #define MyAppVersion "1.0.3"
#endif
#ifndef SourceDir
  #define SourceDir "..\release\HiCode-1.0.3-win32-x64"
#endif
#ifndef OutputDir
  #define OutputDir "..\release\installer"
#endif

[Setup]
AppId={{48CBF983-48C1-4C31-B5D0-05DE5AD0103E}
AppName=HiCode
AppVersion={#MyAppVersion}
AppVerName=HiCode {#MyAppVersion}
AppPublisher=YH2021-cc
AppPublisherURL=https://github.com/YH2021-cc/HiCode
AppSupportURL=https://github.com/YH2021-cc/HiCode
AppUpdatesURL=https://github.com/YH2021-cc/HiCode/releases
DefaultDirName=D:\HiCode
DisableDirPage=yes
DefaultGroupName=HiCode
DisableProgramGroupPage=yes
DisableWelcomePage=no
AllowNoIcons=yes
PrivilegesRequired=lowest
OutputDir={#OutputDir}
OutputBaseFilename=HiCode-{#MyAppVersion}-Setup
SetupIconFile=..\app\icon.ico
UninstallDisplayIcon={app}\HiCode.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no
SetupLogging=yes
UsePreviousAppDir=no
VersionInfoVersion={#MyAppVersion}
VersionInfoCompany=YH2021-cc
VersionInfoDescription=HiCode 安装程序
VersionInfoProductName=HiCode
VersionInfoProductVersion={#MyAppVersion}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\HiCode"; Filename: "{app}\HiCode.exe"
Name: "{group}\卸载 HiCode"; Filename: "{uninstallexe}"
Name: "{autodesktop}\HiCode"; Filename: "{app}\HiCode.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\HiCode.exe"; Description: "{cm:LaunchProgram,HiCode}"; Flags: nowait postinstall skipifsilent
