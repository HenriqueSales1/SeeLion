<img src="assets/icons/seelion.png" alt="" width="84" align="left">

# SeeLion

**Monitoramento, manutenção e pesquisa para Windows 10 e 11.** Acompanhe o uso do computador, encontre o processo que está consumindo recursos, atualize programas pelo WinGet e revise arquivos antes de liberar espaço.

[Instalação](#instalação) · [Pesquisa global](#pesquisa-global) · [Guia das abas](#guia-das-abas) · [Desenvolvimento](#desenvolvimento) · [Licença](#licença)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seelion-desempenho-dark.png">
  <img src="docs/screenshots/seelion-desempenho-light.png" alt="Painel do SeeLion com o histórico de CPU, GPU, memória e atividade dos discos no último minuto" width="1100">
</picture>

<sub>As capturas mostram a interface do SeeLion com dados de demonstração. Abra o painel em [modo claro](docs/screenshots/seelion-desempenho-light.png), [modo escuro](docs/screenshots/seelion-desempenho-dark.png) ou [Windows XP](docs/screenshots/seelion-desempenho-xp.png).</sub>

## Instalação

O SeeLion é um aplicativo de área de trabalho em português para **Windows 10 ou 11 de 64 bits (x64)**. A interface usa o [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Se faltar esse componente, o instalador tenta baixá-lo. A aba Aplicativos usa o [WinGet](https://learn.microsoft.com/pt-br/windows/package-manager/winget/).

> [!WARNING]
> **O instalador faz uma instalação limpa.** Ele desinstala o Sysmon de Henrique Sabino Sales e a instalação anterior do SeeLion. Também apaga o conteúdo da pasta de instalação do SeeLion e redefine as preferências, o atalho de pesquisa e o cache da conta atual. Para manter o Sysmon instalado, use o [executável compilado localmente](#compilar-o-executável) sem rodar o instalador.

1. Quando houver uma versão pública, baixe `SeeLion-Setup-<versão>.exe` em **Releases** no GitHub. Se estiver usando o código-fonte, veja [como compilar](#desenvolvimento).
2. Feche o Sysmon e o SeeLion pelo menu da bandeja, ao lado do relógio.
3. Execute o instalador, confira o resumo e autorize a instalação. Escolha se deseja um atalho na área de trabalho e a inicialização com o Windows.
4. Abra o SeeLion pelo menu Iniciar. Em **Configurações**, escolha o tema e grave o atalho de pesquisa.

**Fechar a janela mantém o SeeLion na bandeja.** Dê dois cliques no ícone para voltar ao painel. Para encerrar o aplicativo e liberar o atalho global, clique com o botão direito no ícone e escolha **Sair do SeeLion**.

## Pesquisa global

Clique em **Pesquisar** na barra lateral ou use o atalho configurado, mesmo quando o painel estiver fechado. O primeiro caractere define onde pesquisar.

| Digite | Resultado |
| --- | --- |
| `Calculadora` | Abre um aplicativo do menu Iniciar. Também aceita nomes de abas, como `Processos`. |
| `/relatório` | Lista até 30 arquivos do índice do Windows. Ao escolher um deles, o Explorador abre a pasta com o arquivo selecionado. |
| `@como liberar espaço no Windows` | Abre a pesquisa no Google pelo navegador padrão. |
| `>Get-Date` | Mostra o comando para confirmação e, se autorizado, executa-o em uma janela do Windows PowerShell. |

<img src="docs/screenshots/seelion-pesquisa.png" alt="Busca por /relatório com três arquivos, seus caminhos e a opção de pesquisar no Explorador" width="650">

Use <kbd>↑</kbd> e <kbd>↓</kbd> para navegar, <kbd>Enter</kbd> para escolher e <kbd>Esc</kbd> para fechar. Se um arquivo não aparecer no índice, escolha **Pesquisar no Explorador**.

### Configurar o atalho

Em **Configurações → Pesquisa global**, clique em **Gravar atalho**, pressione a combinação e clique em **Salvar atalho**. Por exemplo, <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>Espaço</kbd>. Se precisar, use **Incluir Win** durante a gravação.

A opção <kbd>Win</kbd> + <kbd>Espaço</kbd> substitui a troca de idioma enquanto o SeeLion estiver em execução. Desmarque-a para recuperar a combinação anterior ou use **Desativar** para liberar o atalho.

> [!IMPORTANT]
> O prefixo `>` aceita um comando de uma linha, com até 512 caracteres. Confira o texto completo antes de confirmar. O SeeLion bloqueia a execução quando está elevado ou quando não consegue verificar os privilégios da conta.

## Guia das abas

[Desempenho](#desempenho) · [Processos](#processos) · [Aplicativos](#aplicativos) · [Limpeza](#limpeza) · [Configurações](#configurações)

### Desempenho

Os quatro gráficos compartilham o histórico do último minuto. Clique em um painel para ampliá-lo e pressione <kbd>Esc</kbd> para voltar. Passe o ponteiro sobre o gráfico ou use as setas com o gráfico em foco para consultar uma amostra.

| Painel | O que observar |
| --- | --- |
| CPU | Alterne entre **Gráfico** e **Núcleos** para distinguir o uso total da carga de cada processador lógico. |
| GPU | Confira utilização, memória dedicada e compartilhada. A disponibilidade de temperatura e outros sensores depende do hardware e do driver. |
| Memória | Compare a RAM em uso com a disponível e acompanhe o pico registrado. |
| Discos | Compare leitura e gravação em MiB/s. Escolha um disco físico ou mantenha a visão conjunta. |

**Para investigar lentidão**, abra **Processos** pelo painel de CPU ou memória. A lista começa ordenada pelo recurso escolhido.

### Processos

A busca por nome filtra a tabela e os rankings de CPU e memória. Clique em qualquer ponto de um cabeçalho para ordenar a coluna. Clique novamente para inverter a ordem.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seelion-processos-dark.png">
  <img src="docs/screenshots/seelion-processos-light.png" alt="Processos agrupados por nome, com rankings de CPU e memória e contagem de instâncias" width="1100">
</picture>

Use **Pausar lista** para evitar que as linhas mudem de posição. Com o botão direito sobre um processo, escolha se deseja finalizar uma instância ou a árvore de processos. Confira o PID, o caminho e os processos afetados antes de confirmar. O encerramento forçado pode descartar trabalho não salvo.

### Aplicativos

A lista reúne os programas identificados pelo WinGet. Use **Com atualização** para ver as versões disponíveis ou **Mostrar detalhes técnicos** para conferir identificadores e fontes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seelion-aplicativos-dark.png">
  <img src="docs/screenshots/seelion-aplicativos-light.png" alt="Programas com atualização disponível, versões instaladas e novas, com um aplicativo selecionado" width="1100">
</picture>

- Selecione programas individualmente ou use **Todos** para marcar os elegíveis no filtro atual. Confira a contagem de itens selecionados fora do filtro antes de continuar.
- Acompanhe a atualização de cada programa pela própria linha. Algumas instalações podem solicitar permissão de administrador.
- Na desinstalação, revise os processos relacionados. Você pode autorizar o fechamento deles antes de iniciar o desinstalador. O programa pode solicitar outras confirmações.

A desinstalação não inclui uma varredura automática para apagar chaves do Registro. A [documentação sobre desinstalação e resíduos](docs/desinstalacao-e-residuos.md) explica os critérios de associação e as limitações.

### Limpeza

Clique em **Analisar arquivos** para estimar o espaço ocupado. O gráfico mostra a proporção de cada categoria. Passe o ponteiro sobre um setor para consultar os valores ou abra o ícone de informação da categoria.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seelion-limpeza-dark.png">
  <img src="docs/screenshots/seelion-limpeza-light.png" alt="Gráfico de espaço por categoria e lista de caches e temporários com a estimativa da seleção junto ao botão Revisar limpeza" width="1100">
</picture>

Há dois caminhos para liberar espaço. A diferença mais importante é o destino dos arquivos.

```mermaid
flowchart TD
    A[Limpeza] --> B[Analisar arquivos]
    B --> C[Selecionar categorias]
    C --> D[Revisar limpeza]
    D --> E[Confirmar exclusão permanente]
    E --> F[Conferir relatório]
    A --> G[Outras ações]
    G --> H[Revisar pastas de aplicativos]
    H --> I[Conferir caminhos e selecionar pastas]
    I --> J[Mover para a Lixeira]
```

- **Categorias de limpeza.** A análise preserva os arquivos. Confira o total selecionado em **Revisar limpeza**. A exclusão é permanente. Se selecionar a Lixeira, ela será esvaziada em todas as unidades.
- **Cache de navegadores.** Salve o trabalho aberto antes de autorizar o fechamento. Sem autorização, ou se o encerramento não puder ser confirmado, o cache é preservado e as demais categorias podem prosseguir.
- **Arquivos do Windows.** Em **Outras ações → Analisar arquivos do Windows**, solicite acesso às categorias protegidas. A autorização vale para uma limpeza por até cinco minutos.
- **Pastas de aplicativos.** A revisão separada apresenta possíveis resíduos em `AppData`. Uma pasta antiga ainda pode conter dados importantes. Confira o caminho antes de movê-la para a Lixeira. O espaço só será liberado quando ela for esvaziada.

### Configurações

Escolha entre **Seguir o Windows**, **Claro**, **Escuro** e **Windows XP**. Nos temas claro e escuro, **Fundo estático** interrompe o movimento do degradê. O SeeLion também respeita a preferência do Windows por movimento reduzido.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seelion-configuracoes-dark.png">
  <img src="docs/screenshots/seelion-configuracoes-light.png" alt="Configurações de aparência, pesquisa global, versão do SeeLion e versão do WinGet" width="1100">
</picture>

O SeeLion consulta as versões públicas no GitHub ao iniciar. Para consultar de novo, clique em **Verificar versão**. Quando há uma atualização, o aviso junto à engrenagem oferece **Ver atualização** e **Agora não**. A segunda opção adia o lembrete daquela versão por 24 horas. O download abre a página da versão no GitHub.

<details>
<summary><strong>Ver o tema Windows XP e o aviso do Clippy</strong></summary>

![Painéis no tema Windows XP com o Clippy anunciando uma atualização simulada](docs/screenshots/seelion-desempenho-xp.png)

O tema muda a aparência do aplicativo. Os requisitos de sistema permanecem os mesmos. A versão apresentada no balão é ilustrativa.

</details>

## Dados e permissões

| Recurso | Dados e destino |
| --- | --- |
| Preferências | A distribuição salva as opções da interface em `%APPDATA%\SeeLion\settings.ini` e o atalho em `%APPDATA%\com.henriquesales.seelion\shortcut.txt`. |
| Pesquisa | Aplicativos e arquivos são consultados no Windows. A busca com `@` envia o texto ao Google quando você abre o resultado. |
| Atualizações | A verificação do SeeLion consulta a API do GitHub. O WinGet usa as fontes de pacotes configuradas no Windows. |
| Administração | Use o painel com uma conta comum. O instalador, determinadas operações do WinGet e a análise de arquivos protegidos podem solicitar elevação. |

## Desenvolvimento

O SeeLion usa **Rust e Tauri 2** para a integração com o Windows. A interface é escrita em HTML, JavaScript e CSS, com Tailwind CSS e daisyUI. O empacotamento usa PowerShell e Inno Setup.

### Preparar o ambiente

Instale o [Rust estável](https://rustup.rs/) com a cadeia MSVC, as ferramentas de compilação C++ e o Windows SDK indicados nos [pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/). Para a interface, instale [Node.js](https://nodejs.org/) e [pnpm](https://pnpm.io/installation).

Abra o PowerShell na raiz do projeto, onde ficam `Cargo.toml` e `package.json`.

```powershell
pnpm install --frozen-lockfile
pnpm run build
cargo run --locked
```

A execução padrão usa a configuração de laboratório. Ela acessa recursos reais do Windows. Para testar operações de exclusão, use arquivos descartáveis. Após editar a interface, repita `pnpm run build` e reinicie o aplicativo.

### Compilar o executável

```powershell
pnpm run build
cargo build --release --locked --features distribution
.\target\release\seelion.exe --window
```

A opção `--window` abre o painel. Para iniciar somente na bandeja, use `--tray`. Antes de substituir um executável em uso, encerre a instância pelo menu da bandeja.

### Testes

```powershell
rustup component add rustfmt clippy
cargo fmt --all -- --check
cargo clippy --workspace --locked --all-targets --features distribution -- -D warnings
cargo test --workspace --locked --features distribution
```

Dois testes dependem do ambiente local e ficam fora da execução padrão. Um lê os contadores dos discos físicos. O outro move uma pasta descartável para a Lixeira. Para executá-los separadamente, use `cargo test --workspace --locked --features distribution -- --ignored`.

### Gerar o instalador

Instale o [Inno Setup 6](https://jrsoftware.org/isinfo.php) e execute na raiz do projeto os comandos abaixo.

```powershell
pnpm run build
.\installer\build-installer.ps1
```

O script usa a versão de [tauri.distribution.conf.json](src-tauri/tauri.distribution.conf.json), verifica a assinatura do instalador do WebView2 e gera `installer\output\SeeLion-Setup-<versão>.exe`. Sem `-SigningThumbprint`, a compilação sai sem assinatura digital. Para assinar, informe a impressão digital de um certificado de assinatura de código válido com chave privada e tenha o SignTool do Windows SDK instalado.

### Onde fica cada parte

| Caminho | Conteúdo |
| --- | --- |
| [src-tauri/src](src-tauri/src/) | Coleta, processos, WinGet, limpeza, pesquisa e integração com a bandeja |
| [ui](ui/) | Páginas HTML e montagem da interface em `dist/` |
| [ui/scripts](ui/scripts/) | Comportamento das abas e da pesquisa global |
| [ui/styles](ui/styles/) | Temas, estilos e configuração do Tailwind e daisyUI |
| [ui/files.json](ui/files.json) | Lista dos arquivos incorporados ao aplicativo durante a compilação |
| [assets](assets/) | Fontes, ícones e recursos visuais |
| [installer](installer/) | Script de compilação e configuração do Inno Setup |
| [docs](docs/) | Capturas de tela e documentação técnica |

## Solução de problemas

<details>
<summary>O aplicativo continua aberto depois de fechar a janela</summary>

O ícone permanece na bandeja para manter a pesquisa global disponível. Confira também os ícones ocultos do Windows. Use **Abrir SeeLion** para voltar ou **Sair do SeeLion** para encerrar.

</details>

<details>
<summary>A lista de aplicativos não carrega</summary>

Use **Configurações → Verificar WinGet**. No PowerShell, execute `winget --version` e `winget list`. Se o comando não existir, confira o **Instalador de Aplicativo** na Microsoft Store. Depois, volte à aba Aplicativos e clique em **Recarregar lista**.

</details>

<details>
<summary>O atalho de pesquisa está indisponível</summary>

Tente outra combinação em **Configurações → Pesquisa global**. Para usar <kbd>Win</kbd> + <kbd>Espaço</kbd>, ative a opção dedicada. Se quiser manter a troca de idioma do Windows, escolha outro atalho.

</details>

<details>
<summary>O GitHub aparece como indisponível</summary>

Confira a conexão e tente **Verificar versão** novamente. A consulta depende de um repositório público acessível. Se o repositório estiver disponível, mas ainda não houver uma versão publicada, o painel informa essa condição separadamente.

</details>

## Contribuições

Ao relatar um problema, inclua a versão do SeeLion, a versão do Windows, a aba afetada e os passos para reproduzir o comportamento. Para problemas em Aplicativos, inclua também a versão do WinGet. Oculte nomes de usuário, caminhos pessoais e outros dados privados nas capturas.

## Licença

O código-fonte do SeeLion é distribuído sob a [licença MIT](LICENSE). Copyright © 2026 Henrique Sabino Sales.

A licença MIT do código não se estende às fontes, aos ícones, às ilustrações, às marcas, às capturas de tela nem aos demais recursos visuais do projeto. Para redistribuir esses materiais, consulte os termos de cada recurso e preserve os avisos aplicáveis.

| Recurso | Licença ou atribuição |
| --- | --- |
| Parkinsans | [SIL Open Font License 1.1](assets/fonts/Parkinsans-OFL.txt) |
| IBM Plex Mono | [SIL Open Font License 1.1](assets/fonts/IBMPlexMono-OFL.txt) |
| Ícones Lucide e derivados de Feather | [ISC e MIT, conforme o ícone](assets/icons/LICENSE-Lucide.txt) |
| Windows, Windows XP e Clippy | Referências a produtos e personagens da Microsoft. O SeeLion é um projeto independente, sem afiliação com a Microsoft. |

As bibliotecas e ferramentas de terceiros mantêm suas respectivas licenças.
