# SeeLion · Desinstalação, resíduos e permissões

## Decisão para esta versão

O WinGet continua responsável pela desinstalação. O SeeLion oferece a opção de encerrar os processos identificados antes de iniciar a operação. A opção começa desmarcada. O usuário vê a identificação de cada processo e pode cancelar. Sem essa opção, o SeeLion não força o encerramento. O desinstalador de cada fabricante ainda pode pedir que o aplicativo seja fechado.

O novo fluxo consulta o Registro em modo de leitura. Ele não remove chaves nem executa uma limpeza adicional após a desinstalação. O módulo de Limpeza já possui uma revisão separada de possíveis pastas órfãs em AppData.

## Como identificar processos relacionados

1. Validar os identificadores e a revisão da lista em Aplicativos.
2. Ler as entradas de desinstalação do Windows. Relacionar o nome completo e, quando disponível, a versão registrada. Evitar homônimos.
3. Conferir o caminho do executável com o executável indicado em DisplayIcon ou com uma pasta específica de instalação compatível com o nome do produto. Descartar relações ambíguas. Conferir a conta, os processos críticos e a identidade do processo.
4. Mostrar o nome e o PID. Se o usuário marcar o encerramento, consultar novamente o inventário e os vínculos antes da operação. Diante de mudanças, parar e pedir nova revisão.
5. Reconsultar o inventário ao final e indicar o resultado por aplicativo.

**Limites.** Pode haver processos sem associação detectável, principalmente em aplicativos portáteis, da Store, com versões divergentes ou que usam executáveis compartilhados. O vínculo é uma inferência. Nomes semelhantes e pastas compartilhadas exigem cuidado. Encerrar um processo à força pode causar perda de dados. Se um encerramento falhar no meio de um lote, os processos já encerrados não são reabertos.

## Proposta para resíduos

A entrada de desinstalação contém metadados como DisplayName e InstallLocation. Esses campos, isoladamente, não provam a autoria de cada arquivo ou valor do Registro. A opção --purge do WinGet se aplica a pacotes portáteis e pode apagar todo o diretório do pacote. Mantenha essa opção fora do fluxo geral. Consulte a [referência do Windows Installer](https://learn.microsoft.com/en-us/windows/win32/msi/uninstall-registry-key) e a [documentação do comando uninstall](https://learn.microsoft.com/en-us/windows/package-manager/winget/uninstall).

| Etapa | Trabalho proposto | Critério de conclusão |
|---|---|---|
| 1 · Inventário | Capturar metadados do produto antes de chamar o WinGet. Manter a captura apenas na sessão. | Nenhuma escrita em disco ou no Registro durante a análise de candidatos. |
| 2 · Verificação | Exigir sucesso do desinstalador e ausência do identificador na nova lista. Suspender a análise em caso de reinicialização pendente ou inventário inconclusivo. | Uma falha nunca oferece remoção de resíduos. |
| 3 · Revisão | Mostrar caminho, tamanho e evidência do vínculo. Separar cache, preferências e possíveis dados pessoais. | Nenhuma pré-seleção. Documentos, saves, perfis de navegador e pastas compartilhadas ficam fora da limpeza automática. |
| 4 · Pastas | Reutilizar as verificações de caminho do módulo de Limpeza. Conferir novamente a identidade da pasta e o conteúdo. Excluir junções, redirecionamentos e alvos que mudaram. | Somente itens confirmados podem ir para a Lixeira. Cancelamento preserva os arquivos. |
| 5 · Registro | Começar com relatório de leitura de chaves específicas do produto em HKCU. Não varrer por palavras nem remover ramos inteiros do fornecedor. | Chaves compartilhadas, de sistema ou sem prova de propriedade permanecem intactas. Só estudar escrita após testar cópia de segurança e restauração. |

## Permissões

O instalador usa PrivilegesRequired=admin e inicia o SeeLion com runasoriginaluser. Manter o monitor, a pesquisa e o gerenciamento cotidiano no contexto do usuário. A elevação permanece pontual nas operações que já a suportam. Um pedido negado deve produzir um resultado claro e permitir nova tentativa. Consulte [Como funciona o Controle de Conta de Usuário](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/how-it-works).

Sugestão para Configurações — exibir um diagnóstico do WinGet com versão, disponibilidade e último erro. Oferecer uma ação para copiar informações sem caminhos pessoais. A consulta atual mostra a versão local, sem atualizar o WinGet.

## Testes antes de permitir remoção de resíduos

- Usar uma máquina virtual descartável e dois aplicativos de teste do mesmo fornecedor, incluindo uma pasta e uma chave compartilhadas.
- Exercitar cancelamento, UAC recusado, aplicativo reaberto, inventário incompleto e reinstalação entre análise e confirmação.
- Verificar que alterações concorrentes, junções e arquivos bloqueados interrompem a remoção dos itens afetados.
- Conferir restauração pelo Windows e validar que o outro aplicativo continua funcionando.
