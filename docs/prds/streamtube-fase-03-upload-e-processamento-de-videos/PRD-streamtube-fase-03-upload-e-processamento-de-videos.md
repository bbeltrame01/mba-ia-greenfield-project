### PRD: StreamTube Fase 03: Upload e Processamento de Vídeos

Versão: 1.0
Data: 2026-12-24
Responsável: Bruno Beltrame

---

### Resumo

O StreamTube é uma plataforma de compartilhamento de vídeos cujas Fases 01 (configuração base) e 02 (autenticação, usuários e canais) já estão entregues. A Fase 03 acrescenta ao backend o upload de vídeos de até 10GB sem travar a API, o processamento automático em segundo plano (duração, metadados e thumbnail), uma URL única por vídeo, a reprodução via streaming e o download. É uma entrega de backend: API, worker, infraestrutura em Docker e artefatos do processo de desenvolvimento orientado por IA.

---

### Contexto e problema

Público-alvo
- Usuários autenticados, donos de um canal, que enviam vídeos
- Espectadores que assistem e baixam vídeos
- Equipe de desenvolvimento, que dá continuidade às próximas fases do projeto

Cenários de uso chave
- O dono de um canal inicia o envio de um vídeo de até 10GB e o vídeo passa a existir como rascunho
- O sistema processa o vídeo enviado em segundo plano, extraindo duração e metadados e gerando o thumbnail
- O dono do canal consulta o vídeo e sabe se ele está em rascunho, processando, pronto ou com erro
- O espectador reproduz o vídeo pela URL única, sem baixar o arquivo completo
- O usuário baixa o arquivo do vídeo

Onde essa feature será implantada
- Backend existente em nestjs-project/ (NestJS 11, TypeORM e PostgreSQL 17), executado em Docker Compose. A fase acrescenta o módulo de vídeos à API e três componentes novos à stack: object storage compatível com S3 (MinIO no ambiente local), fila de processamento e worker de vídeo com FFmpeg.

Problemas priorizados
- A plataforma ainda não permite enviar, armazenar nem assistir vídeos: não existem módulo de vídeo, tabela de vídeos, object storage, fila nem worker. Impacto: A função central do produto não existe e as Fases 04 (gerenciamento) e 05 (página de visualização) ficam bloqueadas. Prioridade: alta
- Passar arquivos de até 10GB pela API prenderia seus recursos durante todo o envio. Impacto: Um único upload grande poderia degradar ou travar o sistema para os demais usuários. Prioridade: alta
- Extrair informações de vídeo é uma operação pesada para ser feita durante a requisição. Impacto: O usuário ficaria bloqueado aguardando o processamento. Prioridade: alta

---

### Objetivos e métricas

| Objetivo | Métrica | Meta |
| --- | --- | --- |
| Permitir o upload de arquivos grandes sem travar o sistema | Tamanho máximo de arquivo aceito | 10GB por vídeo |
| Manter a API livre durante o envio | Bytes do arquivo de vídeo que trafegam pela API no upload | 0 |
| Processar automaticamente os vídeos enviados | Vídeos válidos com upload concluído que chegam a pronto com duração, metadados e thumbnail, sem ação manual | 100% nos testes automatizados |
| Garantir identificação única por vídeo | Conflitos de URL entre vídeos | 0 |
| Reproduzir sem exigir o download completo | Requisições de trecho do vídeo atendidas apenas com o trecho pedido | 100% nos testes automatizados |

---

### Escopo

Incluso
- Object storage para arquivos de vídeo e thumbnails
- Fila de processamento em segundo plano e worker que a consome
- Upload de vídeos de até 10GB sem segurar a API durante o envio
- Retomada de upload interrompido por falha de conexão
- Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
- Processamento automático após o upload, com extração de duração e metadados
- Até 3 tentativas automáticas de processamento em caso de falha temporária
- Geração automática de thumbnail a partir de um frame do vídeo
- URL única por vídeo, sem conflito com outros
- Reprodução via streaming
- Download do vídeo pelo usuário
- Tabela de vídeos ligada ao canal, criada por migration versionada
- Serviços de object storage, fila e worker no compose.yaml do backend
- Artefatos do workflow: decisões técnicas, contexto, validação, referências de bibliotecas, plano e progresso da fase
- Atualização do CLAUDE.md com a seção de vídeos

Fora de escopo
- Interface de vídeo no next-frontend/
- Transcodificação ou conversão de formato dos vídeos
- Reprocessamento manual de vídeos com erro
- Limpeza automática de uploads abandonados
- Edição de título, descrição e categoria e thumbnail customizada (Fase 04)
- Visibilidade pública ou unlisted e fluxo de publicação (Fase 04)
- Painel de gerenciamento e página pública do canal (Fase 04)
- Player, contagem de visualizações e sugestões de vídeos (Fase 05)
- Likes, comentários e inscrições (Fase 06)
- Página inicial, busca e ambiente de produção (Fase 07)
- Reescrita dos módulos entregues nas Fases 01 e 02

---

### Requisitos funcionais

#### FR-001 Iniciar upload com pré-cadastro como rascunho
Ao iniciar o upload, o sistema deve criar automaticamente o registro do vídeo com status rascunho, ligado ao canal do usuário autenticado. São aceitos arquivos MP4 e WebM de até 10GB.

**Fluxo principal**
- O usuário autenticado solicita o início do upload, informando o título do vídeo e os dados do arquivo
- O sistema valida os dados e identifica o canal do usuário
- O sistema cria o vídeo como rascunho, com sua URL única
- O sistema devolve a identificação do vídeo e as instruções para o envio do arquivo

**Fluxos alternativos e exceções**
- Upload iniciado e não concluído: o vídeo permanece como rascunho e pode ser retomado

**Erros previstos**
- Usuário não autenticado
- Título não informado
- Tamanho informado acima de 10GB
- Formato diferente de MP4 ou WebM
- Dados do arquivo ausentes ou inválidos

**Prioridade:** alta

---

#### FR-002 Enviar arquivo de até 10GB sem passar pela API
O sistema deve receber arquivos de até 10GB diretamente no object storage, sem que o conteúdo trafegue pela API.

**Fluxo principal**
- O cliente recebe da API a autorização temporária de envio
- O cliente envia o arquivo diretamente ao object storage
- A API continua atendendo outras requisições durante o envio

**Fluxos alternativos e exceções**
- Nenhum identificado

**Erros previstos**
- Autorização de envio expirada
- Arquivo recebido acima de 10GB

**Prioridade:** alta

---

#### FR-003 Retomar upload interrompido
Após uma falha de conexão, o sistema deve permitir que o dono retome o envio do ponto em que parou, reenviando apenas as partes que faltam.

**Fluxo principal**
- O envio é interrompido e o vídeo permanece como rascunho
- O dono do vídeo solicita a retomada
- O sistema informa quais partes já foram recebidas e autoriza o envio das que faltam
- O cliente envia as partes restantes diretamente ao object storage
- O upload segue para a conclusão normal

**Fluxos alternativos e exceções**
- Autorização de envio expirada durante a interrupção: o sistema emite nova autorização para as partes que faltam

**Erros previstos**
- Vídeo inexistente
- Vídeo pertence a outro canal
- Upload já concluído ou não mais disponível para retomada

**Prioridade:** alta

---

#### FR-004 Concluir upload e disparar o processamento
Ao fim do envio, o sistema deve confirmar que o arquivo está no storage, mudar o vídeo para processando e publicar o trabalho na fila.

**Fluxo principal**
- O cliente informa a conclusão do envio
- O sistema confirma a presença do arquivo no object storage
- O sistema muda o status para processando e publica o trabalho na fila
- O sistema responde sem esperar o processamento

**Fluxos alternativos e exceções**
- Conclusão repetida para o mesmo vídeo: o processamento não é duplicado

**Erros previstos**
- Vídeo inexistente
- Vídeo pertence a outro canal
- Arquivo ausente ou incompleto no storage
- Status atual do vídeo não permite a conclusão

**Prioridade:** alta

---

#### FR-005 Extrair duração e metadados
O worker deve consumir o trabalho da fila e extrair automaticamente a duração e os metadados do vídeo.

**Fluxo principal**
- O worker recebe o trabalho da fila
- O worker lê o vídeo no object storage
- O worker extrai duração e metadados
- O worker grava as informações no registro do vídeo

**Fluxos alternativos e exceções**
- Falha temporária: o trabalho é repetido automaticamente, até o limite de 3 tentativas
- Arquivo inválido: o vídeo vai direto para erro, sem novas tentativas

**Erros previstos**
- Arquivo corrompido ou que não é um vídeo válido
- Object storage ou banco indisponível durante o processamento

**Prioridade:** alta

---

#### FR-006 Gerar thumbnail automaticamente
O worker deve gerar o thumbnail a partir de um frame do vídeo e guardá-lo no object storage.

**Fluxo principal**
- O worker extrai um frame do vídeo
- O worker salva a imagem no object storage
- O worker grava a chave do thumbnail no registro do vídeo

**Fluxos alternativos e exceções**
- Vídeo muito curto: o frame escolhido precisa existir dentro da duração do vídeo

**Erros previstos**
- Falha ao extrair o frame
- Falha ao salvar a imagem no storage

**Prioridade:** alta

---

#### FR-007 Controlar o ciclo de status do vídeo
O sistema deve refletir no banco o ciclo rascunho, processando e pronto ou erro, e permitir que o dono consulte a situação do vídeo.

**Fluxo principal**
- O vídeo nasce como rascunho
- Passa a processando quando o upload é concluído
- Passa a pronto quando duração, metadados e thumbnail estão gravados

**Fluxos alternativos e exceções**
- Falha temporária no processamento: até 3 tentativas automáticas, com espera crescente, mantendo o status processando
- Esgotadas as 3 tentativas: o vídeo passa a erro
- Arquivo inválido: o vídeo passa a erro imediatamente

**Erros previstos**
- Transição de status inválida
- Consulta a vídeo inexistente
- Consulta a vídeo não pronto por quem não é o dono

**Prioridade:** alta

---

#### FR-008 Gerar URL única por vídeo
O sistema deve atribuir a cada vídeo um identificador público curto e único, usado na sua URL.

**Fluxo principal**
- O sistema gera o identificador ao criar o vídeo
- O banco garante a unicidade do identificador
- O vídeo passa a ser localizado por esse identificador

**Fluxos alternativos e exceções**
- Colisão na geração: o sistema gera outro identificador antes de salvar

**Erros previstos**
- Identificador inexistente

**Prioridade:** alta

---

#### FR-009 Reproduzir vídeo via streaming
O sistema deve permitir a reprodução do vídeo por trechos, sem exigir o download completo do arquivo. A reprodução de vídeos prontos é aberta a qualquer pessoa que tenha a URL, sem login.

**Fluxo principal**
- O espectador acessa um vídeo pronto pela sua URL única
- O cliente pede um trecho do vídeo
- O sistema entrega apenas o trecho pedido
- O cliente pede novos trechos conforme a reprodução avança ou a posição muda

**Fluxos alternativos e exceções**
- Nenhum identificado

**Erros previstos**
- Vídeo inexistente
- Vídeo ainda não está pronto
- Trecho pedido fora do tamanho do arquivo

**Prioridade:** alta

---

#### FR-010 Baixar vídeo
O sistema deve permitir que qualquer pessoa com a URL baixe o arquivo de um vídeo pronto, sem login.

**Fluxo principal**
- O usuário solicita o download de um vídeo pronto
- O sistema disponibiliza o arquivo como download

**Fluxos alternativos e exceções**
- Nenhum identificado

**Erros previstos**
- Vídeo inexistente
- Vídeo ainda não está pronto

**Prioridade:** alta

---

### Requisitos não funcionais

Performance
- Upload de até 10GB por arquivo sem segurar a API durante o envio
- Processamento de vídeo sempre em segundo plano, fora do ciclo da requisição
- Início da reprodução sem download completo do arquivo
- p95 menor que 150 ms nas rotas de controle da API (início, retomada, conclusão e consulta), sem contar a transferência dos bytes do vídeo, inclusive durante um upload de 10GB

Disponibilidade
- 99,9% em ambiente de produção, que será configurado na Fase 07

Segurança e autorização
- Início, retomada e conclusão de upload exigem autenticação pelo guard JWT global já existente
- Somente o dono do canal pode retomar e concluir o upload dos seus vídeos
- Validação de entrada pelo ValidationPipe global já existente
- Reprodução e download de vídeos prontos são anônimos; vídeos em rascunho, processando ou com erro são visíveis apenas ao dono
- Autorizações de envio ao object storage são temporárias e restritas ao arquivo do próprio vídeo
- Rate limiting com limites adequados às rotas de vídeo: o limite global atual, de 10 requisições por minuto, não pode impedir a reprodução, a retomada nem a consulta de status

Observabilidade
- Logs estruturados na API e no worker, com o identificador do vídeo
- Métricas de erro por endpoint na API e por trabalho processado no worker

Confiabilidade e integridade de dados
- Status do vídeo persistido no banco e coerente com o processamento
- Unicidade da URL garantida pelo banco de dados
- Falha no processamento deixa o vídeo com status erro, nunca preso em processando
- Até 3 tentativas automáticas em falhas temporárias, com processamento seguro para repetição
- Prazo e mecanismo para detectar vídeos parados em processando definidos na etapa de research

Compatibilidade e portabilidade
- Uso da API do S3, com MinIO no ambiente local e possibilidade de troca por S3 em produção
- Todos os serviços executam em containers e se comunicam pelo nome do serviço do Docker Compose, nunca por localhost
- Upload de arquivos MP4 e WebM

Compliance
- A definir (não levantado na entrevista)

Acessibilidade no frontend consumidor
- A definir (não levantado na entrevista)

---

### Arquitetura e abordagem

Abordagem
- Extensão do backend NestJS existente com um módulo de vídeos e processamento assíncrono. A API trata regras de negócio, autorização e publicação de trabalhos; o arquivo vai direto do cliente ao object storage; a fila desacopla a API do worker, que roda em container separado. A comunicação é síncrona (REST) entre cliente e API e assíncrona (fila) entre API e worker.

Componentes
- API NestJS: novo módulo de vídeos, seguindo as convenções do projeto e o módulo auth/ como referência de forma
- Worker de vídeo: processo em container separado, com FFmpeg e ffprobe
- Fila de mensagens: tecnologia a definir na etapa de research. Precisa oferecer entrega persistente, até 3 tentativas com espera crescente e execução em container ou serviço do Compose
- Object storage: MinIO no ambiente local, compatível com S3
- PostgreSQL 17: nova tabela de vídeos com canal, título, status, chaves de storage do arquivo e do thumbnail, duração, metadados e identificador da URL única

Integrações
- Módulo auth/ e guard JWT global, para identificar o usuário
- Módulo channels/, para ligar o vídeo ao canal do usuário (relação 1:1 entre usuário e canal)
- Filtro de exceções de domínio e documentação OpenAPI já existentes
- API do S3, para armazenamento de vídeos e thumbnails

### Decisões e trade-offs

#### Decisão: Usar object storage compatível com S3, com MinIO no ambiente local
- **Justificativa:** É a definição da arquitetura do projeto e permite trocar por S3 em produção mantendo a mesma API
- **Trade-off:** Acrescenta um serviço à infraestrutura e exige definir a organização de buckets e chaves

#### Decisão: Não trafegar o arquivo de vídeo pela API no upload
- **Justificativa:** Segurar até 10GB na API travaria o sistema
- **Trade-off:** O fluxo passa a ter mais etapas, com início, envio direto ao storage e confirmação de conclusão

#### Decisão: Processar vídeos em worker separado, alimentado por fila
- **Justificativa:** O processamento é pesado e não pode bloquear o usuário nem a API
- **Trade-off:** O vídeo não fica pronto imediatamente após o envio, e a operação passa a ter mais componentes para monitorar

#### Decisão: Limitar o upload a MP4 e WebM, sem transcodificação
- **Justificativa:** São formatos que os navegadores costumam reproduzir sem conversão
- **Trade-off:** Usuários com arquivos em outros formatos precisam converter antes de enviar

#### Decisão: Liberar reprodução e download anônimos de vídeos prontos
- **Justificativa:** A visão do produto prevê acesso anônimo, e a visibilidade só é definida na Fase 04
- **Trade-off:** Até a Fase 04, quem tiver a URL acessa o vídeo sem que o dono possa restringir

#### Decisão: Repetir o processamento até 3 vezes antes de marcar erro
- **Justificativa:** Falhas temporárias de storage, banco ou worker não devem exigir novo upload
- **Trade-off:** O status erro demora mais a aparecer, e o processamento precisa ser seguro para repetição

#### Decisão: Suportar retomada de upload
- **Justificativa:** O plano do projeto pede retomada em falha de conexão, e reenviar até 10GB do zero é custoso
- **Trade-off:** Exige controlar as partes já enviadas e lidar com uploads abandonados no storage

---

### Dependências

#### Técnica: Fases 01 e 02 do backend
O backend existente precisa estar de pé, com a suíte de testes verde, fornecendo autenticação, usuários e o canal criado no cadastro.

#### Técnica: Decisões técnicas da fase
O documento docs/decisions/technical-decisions-phase-03-videos.md precisa fechar fila, estratégia de upload, streaming, processamento, URL única e ciclo de status antes do planejamento.

#### Técnica: Plano da fase validado
O validation.md em docs/phases/phase-03-videos/ precisa terminar com status clean, e o plano phase-03-videos.md precisa estar completo, antes da implementação.

#### Externa: Imagens Docker e bibliotecas
MinIO, a tecnologia de fila escolhida, FFmpeg e as bibliotecas cliente precisam estar disponíveis, com documentação oficial consultada via context7 na versão instalada.

---

### Riscos e mitigação

#### Falha de conexão durante um upload de até 10GB
- **Probabilidade:** alta
- **Impacto:** O envio é interrompido e, sem retomada, o usuário teria de reenviar o arquivo inteiro
- **Mitigação:**
  - Permitir a retomada do upload, enviando apenas as partes que faltam
- **Plano de contingência:** Manter o vídeo como rascunho e permitir novo envio

#### Falha ou interrupção do worker durante o processamento
- **Probabilidade:** media
- **Impacto:** Vídeo sem duração, metadados ou thumbnail, ou preso em processando
- **Mitigação:**
  - Repetir automaticamente até 3 vezes, com espera crescente
  - Tornar o processamento seguro para repetição
- **Plano de contingência:** Marcar o vídeo com erro e registrar a causa nos logs para diagnóstico

#### Consumo elevado de armazenamento por vídeos grandes
- **Probabilidade:** media
- **Impacto:** Aumento de custo e esgotamento de espaço em disco
- **Mitigação:**
  - Limitar cada arquivo a 10GB
  - Organizar as chaves de storage por vídeo, para localizar e remover arquivos
- **Plano de contingência:** Remover manualmente arquivos de uploads abandonados ou de vídeos com erro

#### Plano insuficiente antes da implementação
- **Probabilidade:** media
- **Impacto:** Retrabalho e reprovação nos critérios de aceite
- **Mitigação:**
  - Iterar validação e resolução até o validation.md ficar clean
  - Revisar criticamente cada artefato gerado por IA
- **Plano de contingência:** Interromper a implementação, voltar ao plan-resolve e regenerar o plano

---

### Critérios de aceitação

Checklist objetivo que define se a feature está pronta.

- Ao iniciar um upload com título, existe no banco um vídeo com status rascunho ligado ao canal do usuário autenticado; sem título, o início é recusado
- Início, retomada e conclusão são recusados sem autenticação, e retomada e conclusão são recusadas para quem não é o dono do vídeo
- Um arquivo de até 10GB é enviado ao object storage sem que seu conteúdo passe pela API, que continua respondendo a outras requisições durante o envio
- Um upload acima de 10GB ou em formato diferente de MP4 e WebM é recusado
- Um upload interrompido é retomado enviando apenas as partes que faltam, e o arquivo final é íntegro
- Após a conclusão do upload, o vídeo passa a processando e, sem ação manual, a pronto, com duração, metadados e thumbnail gravados
- Um arquivo inválido termina com status erro sem novas tentativas, e uma falha temporária é repetida até 3 vezes antes de o status passar a erro
- Cada vídeo tem uma URL única, garantida por restrição de unicidade no banco
- Uma requisição de trecho do vídeo recebe apenas o trecho pedido, sem exigir o download completo
- O download de um vídeo pronto entrega o arquivo íntegro, sem exigir login
- Um vídeo que não está pronto não pode ser reproduzido nem baixado, e só o dono pode consultar a sua situação
- No teste de carga, com 20 usuários simultâneos por 5 minutos durante um upload de 10GB, as rotas de controle da API (início, retomada, conclusão e consulta) mantêm p95 menor que 150 ms
- Object storage, fila e worker sobem via docker compose junto com o backend
- A migration cria a tabela de vídeos com relação ao canal
- O documento technical-decisions-phase-03-videos.md traz fila, estratégia de upload, streaming, processamento, thumbnail, URL única e ciclo de status decididos e justificados
- A pasta docs/phases/phase-03-videos/ contém context.md, validation.md com status clean, library-refs.md, phase-03-videos.md e progress.md
- O plano contém SIs no formato SI-03.x, Technical Specifications (Data Model, API Contracts, Authorization Matrix, Error Catalog e Events/Messages), Dependency Map e Deliverables
- npm test e npm run test:e2e passam por completo, npx tsc --noEmit termina com código 0 e npm run lint passa
- Todo o trabalho foi feito em branch feature/* criada a partir de dev, sem commit direto na main
- O CLAUDE.md descreve módulo de vídeos, endpoints, fila, worker e storage sem citar arquivos ou comportamentos inexistentes

---

### Testes e validação

Tipos de teste obrigatórios
- Unitário (*.spec.ts)
- Integração com banco, storage e fila reais do Compose (*.integration-spec.ts)
- End-to-end via supertest (*.e2e-spec.ts)
- Carga: 20 usuários simultâneos por 5 minutos nas rotas de controle da API durante um upload de 10GB
- Verificação de tipos (npx tsc --noEmit) e lint (npm run lint)

Estratégia de validação
- Implementação SI a SI, avançando apenas com a suíte do SI verde, e execução da suíte completa ao final. A infraestrutura real do Compose é usada nos testes, sem mock do que pode ser exercitado de verdade. Os critérios de aceite são revisados item a item antes do push.
