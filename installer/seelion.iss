#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef AppBinary
  #error AppBinary deve apontar para a build Tauri de distribuicao.
#endif
#ifndef WebViewBootstrapper
  #error WebViewBootstrapper deve apontar para o bootstrapper Microsoft validado.
#endif

[Setup]
AppId={{01A2C149-0A16-7E86-82C9-87F87329B964}
AppName=SeeLion
AppVersion={#AppVersion}
VersionInfoVersion={#GetVersionNumbersString(AppBinary)}
VersionInfoTextVersion={#AppVersion}
VersionInfoProductTextVersion={#AppVersion}
AppPublisher=Henrique Sabino Sales
DefaultDirName={autopf}\SeeLion
DisableDirPage=yes
UsePreviousAppDir=no
DisableReadyPage=no
SetupMutex=Global\SeeLion.Setup
DisableProgramGroupPage=yes
PrivilegesRequired=admin
AppMutex=Local\SeeLion.Tray.SingleInstance
CloseApplications=no
RestartApplications=no
UsePreviousTasks=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=output
OutputBaseFilename=SeeLion-Setup-{#AppVersion}
SetupIconFile=..\assets\seelion.ico
UninstallDisplayIcon={app}\seelion.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "autostart"; Description: "Iniciar o SeeLion (bandeja) com o Windows"
Name: "desktopicon"; Description: "Criar um atalho na Área de Trabalho"; Flags: unchecked

[Files]
Source: "{#AppBinary}"; DestDir: "{app}"; DestName: "seelion.exe"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\seelion.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\icons\LICENSE-Lucide.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\fonts\*-OFL.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#WebViewBootstrapper}"; Flags: dontcopy noencryption

[Icons]
Name: "{autoprograms}\SeeLion"; Filename: "{app}\seelion.exe"; Parameters: "--window"; IconFilename: "{app}\seelion.ico"
Name: "{autodesktop}\SeeLion"; Filename: "{app}\seelion.exe"; Parameters: "--window"; IconFilename: "{app}\seelion.ico"; Tasks: desktopicon

[Registry]
Root: HKLM; Subkey: "SOFTWARE\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "SeeLion"; ValueData: """{app}\seelion.exe"" --tray"; Flags: uninsdeletevalue; Tasks: autostart
Root: HKLM; Subkey: "SOFTWARE\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "SeeLion"; Flags: deletevalue; Check: not WizardIsTaskSelected('autostart')

[Run]
Filename: "{app}\seelion.exe"; Parameters: "--window"; Description: "Iniciar o SeeLion agora"; Flags: nowait postinstall skipifsilent runasoriginaluser

[Code]
const
  RuntimeKey = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  ProductKey = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\';
  LegacyKey = '{6B0E7C2A-3D41-4F6B-9A55-2C8E1F7D9B34}_is1';
  CurrentKey = '{01A2C149-0A16-7E86-82C9-87F87329B964}_is1';
  ProductMutexes = 'Local\SeeLion.Tray.SingleInstance,' + 'Local\Sysmon.Tray.SingleInstance,Local\Sysmon.Window.InUse';

function RuntimeInstalled: Boolean;
var
  Version: String;
  Packed: Int64;
begin
  Result := False;
  { The application is installed for all users, so require the machine runtime. }
  if RegQueryStringValue(HKLM32, RuntimeKey, 'pv', Version) then
    if StrToVersion(Version, Packed) then
      Result := Packed > 0;
  if Result then
    Log('WebView2 Runtime encontrado: ' + Version);
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo,
  MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := 'Instalação limpa do SeeLion' + NewLine + NewLine +
    'O instalador removerá o Sysmon de Henrique Sabino Sales e qualquer instalação anterior do SeeLion.' +
    NewLine + 'Todos os arquivos da pasta de instalação do SeeLion serão apagados, assim como as preferências, o atalho de pesquisa e o cache do SeeLion desta conta.' +
    NewLine + NewLine + ExpandConstant('{app}') + NewLine + NewLine + MemoTasksInfo;
end;

function IsRedirected(const Path: String): Boolean;
var
  Info: TFindRec;
begin
  Result := True;
  if FindFirst(Path, Info) then
  begin
    Result := (Info.Attributes and $400) <> 0;
    FindClose(Info);
  end;
end;

function PriorUninstaller(const Id, Folder: String): String;
var
  Key, Publisher, Location, Command, Uninstaller: String;
begin
  Result := '';
  Key := ProductKey + Id;
  if not RegKeyExists(HKLM64, Key) then Exit;
  Uninstaller := Folder + '\unins000.exe';
  if not RegQueryStringValue(HKLM64, Key, 'Publisher', Publisher) or
     (Publisher <> 'Henrique Sabino Sales') or
     not RegQueryStringValue(HKLM64, Key, 'InstallLocation', Location) or
     (CompareText(RemoveBackslashUnlessRoot(Location), Folder) <> 0) or
     not RegQueryStringValue(HKLM64, Key, 'UninstallString', Command) or
     (CompareText(RemoveQuotes(Command), Uninstaller) <> 0) or
     IsRedirected(Folder) or IsRedirected(Uninstaller) or
     IsRedirected(Folder + '\unins000.dat') then
    RaiseException('Não foi possível confirmar a instalação em ' + Folder +
      '. Desinstale a versão anterior pelos Aplicativos do Windows e tente novamente.');
  Result := Uninstaller;
end;

procedure UninstallPrior(const Id, Uninstaller: String);
var
  Code, Attempt: Integer;
begin
  if Uninstaller = '' then Exit;
  Log('Desinstalando ' + Uninstaller);
  if not Exec(Uninstaller, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART',
      ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, Code) or
      (Code <> 0) then
    RaiseException('Falha ao desinstalar ' + Uninstaller + ' (código ' + IntToStr(Code) + ').');
  for Attempt := 1 to 50 do
  begin
    if not RegKeyExists(HKLM64, ProductKey + Id) and not FileExists(Uninstaller) then Exit;
    Sleep(100);
  end;
  RaiseException('Desinstalação incompleta. Reinicie o Windows e tente novamente.');
end;

procedure CleanInstall;
var
  Folder, Legacy, Current, Helper: String;
  Code, Attempt: Integer;
begin
  Folder := ExpandConstant('{autopf}\SeeLion');
  if CompareText(ExpandConstant('{app}'), Folder) <> 0 then
    RaiseException('Use a pasta de instalação padrão do SeeLion.');
  Legacy := PriorUninstaller(LegacyKey, ExpandConstant('{autopf}\Sysmon'));
  Current := PriorUninstaller(CurrentKey, Folder);
  { Inno can remove the registry key before its final directory cleanup. }
  if Current = '' then
    for Attempt := 1 to 20 do
    begin
      if not DirExists(Folder) then Break;
      Sleep(100);
    end;
  if FileExists(Folder) or (DirExists(Folder) and ((Current = '') or IsRedirected(Folder))) then
    RaiseException('A pasta ' + Folder + ' não pertence a uma instalação confirmada. Mova a pasta antes de continuar.');
  ExtractTemporaryFile('seelion.exe');
  Helper := ExpandConstant('{tmp}\seelion.exe');
  if CheckForMutexes(ProductMutexes) then
    RaiseException('Feche o Sysmon e o SeeLion pela bandeja antes de continuar.');
  UninstallPrior(LegacyKey, Legacy);
  if (Legacy <> '') and FileExists(ExpandConstant('{autopf}\Sysmon\sysmon.exe')) then
    RaiseException('O executável anterior do Sysmon ainda existe. Reinicie o Windows e tente novamente.');
  UninstallPrior(CurrentKey, Current);
  if (Current <> '') and DirExists(Folder) then
    if IsRedirected(Folder) or not DelTree(Folder, True, True, True) then
      RaiseException('A instalação anterior do SeeLion não pôde ser removida por completo.');
  if not ExecAsOriginalUser(Helper, '--reset-install-profile', ExpandConstant('{tmp}'),
      SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
    RaiseException('Não foi possível limpar os dados desta conta. Feche o SeeLion e tente novamente.');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if CheckForMutexes(ProductMutexes) then
  begin
    Result := 'Feche o Sysmon e o SeeLion pela bandeja e execute o instalador novamente.';
    Exit;
  end;

  if not RuntimeInstalled then
  begin
    Log('WebView2 Runtime ausente. Instalando pelo bootstrapper Microsoft.');
    WizardForm.PreparingLabel.Caption := 'Instalando o Microsoft Edge WebView2 Runtime. Aguarde...';
    try
      ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
      if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'),
        '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, Code) then
        RaiseException('Falha ao iniciar o bootstrapper (código ' + IntToStr(Code) + ').');
      Log('WebView2 bootstrapper: código ' + IntToStr(Code));
      if not RuntimeInstalled then
        RaiseException('O WebView2 não foi detectado após a instalação (código ' + IntToStr(Code) + ').');
    except
      Result := GetExceptionMessage + #13#10 +
        'Verifique sua conexão com a internet ou instale o WebView2 Runtime Evergreen em https://developer.microsoft.com/microsoft-edge/webview2/ e execute o instalador do SeeLion novamente.';
      Log(Result);
      Exit;
    end;
  end;

  try
    CleanInstall;
  except
    Result := GetExceptionMessage;
    Log(Result);
  end;
end;
