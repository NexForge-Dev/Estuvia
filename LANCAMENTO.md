# Lançamento da Estuvia: checklist de go-live

Runbook curto para colocar a Estuvia no ar. A arquitetura de produção é **Vercel (servidor) + Supabase (banco e arquivos)**. Detalhes: [docs/28-ambientes-dev-prod.md](docs/28-ambientes-dev-prod.md) (ambientes), [docs/29-banco-de-dados.md](docs/29-banco-de-dados.md) (banco), [docs/25-production-readiness.md](docs/25-production-readiness.md) (limites conhecidos).

> **A Estuvia não tem cobrança.** Não há planos, preços nem checkout no código. Hoje ela pode ser lançada como serviço **gratuito** (piloto). Para vender, falta decidir o modelo e implementar o pagamento.

## 1. Arquitetura

- **Vercel** roda `api/index.js` (Express) como função serverless; `vercel.json` manda todas as rotas para ela. O disco da Vercel é efêmero: em produção, `DB_PROVIDER=supabase` e `STORAGE_PROVIDER=supabase` são obrigatórios.
- **Supabase de produção:** projeto `trdpcjvyfieumxakhwop` (eu-west-1), marcado como `production`. Uma tabela por entidade (`supabase/migrations/0002_entidades.sql`), buckets privados `estuvia-documents`, `estuvia-community` e `estuvia-meta`. O servidor acessa só com a chave **secret**; RLS ligada.
- **Desenvolvimento** usa `DB_PROVIDER=json` (`data/db.json`) e nunca aponta para o projeto de produção. As travas estão em `server/database.js` e `server/config.js`.

## 2. Variáveis na Vercel (escopo Production)

| Variável | Para quê |
|---|---|
| `NODE_ENV=production`, `APP_ENV=production` | Cookies `Secure`, HSTS, travas de ambiente |
| `DB_PROVIDER=supabase`, `STORAGE_PROVIDER=supabase` | Persistência |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Projeto de produção (chave só de produção) |
| `SUPABASE_PROD_PROJECT_REF`, `SUPABASE_DEV_PROJECT_REF` | Impedem DEV e PROD de abrir o banco errado |
| `JWT_SECRET`, `DOCUMENTS_KEY` | ≥ 32 caracteres, só de produção. **Sem a `DOCUMENTS_KEY` os documentos ficam ilegíveis:** guarde em dois lugares seguros |
| `ALLOWED_ORIGIN` | URL pública (ex.: `https://app.estuvia.com`): proteção CSRF e links de recuperação de senha |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Conta do painel `#/admin` (senha ≥ 12, letras e números) |
| `INVITE_CODES` | Beta fechado: só se cadastra quem tem um dos códigos (vírgula entre eles, 8+ caracteres). Vazio = cadastro aberto. Link: `https://<domínio>/#/cadastro/<código>` |
| `SUPPORT_EMAIL` | Contato mostrado aos estudantes |
| `RESEND_API_KEY`, `EMAIL_FROM` | Recuperação de senha. Sem elas, "Esqueci a senha" responde 503 (no painel: aluno → **Gerar link de nova senha**) |
| `MENTOR_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`, `AI_DAILY_TOKENS_PER_USER` | Opcional: Mentor com IA. Sem elas, Modo Guiado |
| `RADAR_IMPORT_ONLY_HOSTS=www.juntadeandalucia.es` | Fontes do DUA só por importação (ver seção 4) |
| `CRON_SECRET` | 16+ caracteres. Liga a coleta agendada do Radar (`/api/cron/radar`); o Vercel Cron envia o segredo sozinho |
| `YOUTUBE_API_KEY`, `TRAVELPAYOUTS_TOKEN` | Opcional e gratuito: vídeos e preços de passagens |

A lista completa, com comentários, está em `.env.example`. No escopo **Preview**, não deixe nenhuma credencial de produção. Variável nova só vale depois de um **Redeploy**.

Gerar segredos: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` (uma vez para cada).

## 3. Deploy

1. `npm run check && npm test` na `dev`; depois leve a `dev` para a `main` (fast-forward) e faça o push. A Vercel publica a `main`.
2. Se alguma migração nova existir em `supabase/migrations/`, aplique-a no SQL Editor do projeto de produção **antes** do push.
3. Confira o deploy na Vercel (Deployments) e rode o smoke test (seção 6).

## 4. Dados do Radar em produção

Na Vercel não há processo contínuo, então o atualizador do Radar roda por **coleta agendada**: `GET /api/cron/radar`, protegido por `CRON_SECRET`. Cada chamada roda as fontes vencidas, a mais atrasada primeiro, em até ~45 s.

- **Vercel Cron** (`vercel.json`): uma vez por dia, às 05:00 UTC. Funciona em qualquer plano; basta existir `CRON_SECRET` nas variáveis.
- **GitHub Actions** (`.github/workflows/radar-cron.yml`): a cada 2 horas, para manter os prazos frescos. Crie os segredos do repositório `ESTUVIA_CRON_URL` (ex.: `https://app.estuvia.com/api/cron/radar`) e `CRON_SECRET` (o mesmo valor da Vercel). Sem eles, o job não faz nada. Em repositório privado, consome cerca de 360 minutos de Actions por mês.
- **Painel admin → Status** avisa se a coleta agendada parou (mais de 26 h sem rodar).

**DUA (Junta de Andalucía): só por importação.** O site da Junta recusa conexões dos servidores da Vercel (o `robots.txt` falha de lá). Por isso, em produção, `RADAR_IMPORT_ONLY_HOSTS=www.juntadeandalucia.es` tira do agendador as fontes desse site (calendário, BOJA, catálogo e fichas do DUA), e elas são atualizadas a partir de um computador comum:

```bash
ESTUVIA_URL=https://estuvia-pi.vercel.app ESTUVIA_ADMIN_EMAIL=... ESTUVIA_ADMIN_PASSWORD=... npm run radar:import
```

O script coleta com o mesmo pipeline do servidor, numa base temporária, respeitando `robots.txt` e 4 s entre requisições (cerca de 30 min, quase tudo nas ~400 fichas). Depois envia só as páginas públicas para `POST /api/radar/admin/import`, onde elas passam pelo pipeline normal: revisões, histórico e validação são os mesmos de uma coleta direta, e a data registrada é a da coleta. Opções: `--fontes dua-catalogo,dua-fichas`, `--universidades unia,uhu` (só essas universidades), `--salvar arquivo.json` (só coleta) e `--arquivo arquivo.json` (envia uma coleta salva).

**Ambiente novo: o catálogo só fica completo depois da importação.** `data/radar.json` não vai para o git. Sem a importação, um ambiente novo tem só os mestrados da UGR (catálogo próprio dela, ~138) e nenhum das outras 9 universidades. Isso agora aparece de forma visível: a tela Mestrados mostra "Catálogo incompleto" com as siglas das universidades que faltam, e `#/admin/status` mostra **Catálogo de mestrados (DUA)** em erro. Depois da importação, confira com uma conta de teste comum (não precisa ser admin; só leitura):

```bash
ESTUVIA_URL=https://<ambiente> ESTUVIA_EMAIL=<conta de teste> ESTUVIA_PASSWORD=<senha> npm run radar:verify
```

O script conta os mestrados por universidade e sai com erro se alguma das 10 estiver vazia ou se o catálogo do DUA foi importado há mais de 24 h. Referência (importação de 30/11/2026): Almería 73, Cádiz 81, Córdoba 121, Granada 138 (156 com o catálogo próprio da UGR), Huelva 56, Jaén 87, Málaga 102, Pablo de Olavide 53, Sevilla 166, Internacional de Andalucía 46: 923 no DUA, 941 com os 18 da UGR. Números diferentes não são erro (a oferta muda); zero é.

**Coleta automática (Agendador de Tarefas do Windows).** A tarefa *Estuvia Radar (DUA)* roda `%LOCALAPPDATA%\Estuvia\radar-coletor.cmd` de hora em hora, com `--agendado --estado %LOCALAPPDATA%\Estuvia\radar-coletor`. Nesse modo, a base local é mantida entre as execuções e cada vez só as fontes **vencidas** são coletadas, no lote e na frequência definidos em `server/radar/registry.js` (cerca de 16 consultas ao DUA por hora; todas as fichas se renovam em menos de 2 dias). Só roda com o PC ligado e com sua sessão aberta, e uma execução perdida roda quando o PC volta. As credenciais ficam em `%LOCALAPPDATA%\Estuvia\radar-coletor.env` e devem ser de uma conta com o papel **Equipe do Radar**, não a do admin. O log fica em `%LOCALAPPDATA%\Estuvia\radar-coletor.log`.

## 5. Antes de abrir ao público (não técnico)

- [ ] Preencher os `[PREENCHER: ...]` de `public/js/views/legal.js` (razão social, CNPJ, endereço, DPO, operadores, transferência internacional, retenção, idade, preço, foro), revisar com advogado e **tirar o aviso "Rascunho"**. Ao mudar o texto, atualize `UPDATED` ali e `LEGAL_VERSION` em `server/content/legal.js`, e só então mude `LEGAL_DRAFT` para `false` no mesmo arquivo. Enquanto `LEGAL_DRAFT` for `true`, o aviso de texto provisório aparece em todas as telas do app e o servidor recusa qualquer arquivo de documento (403 `envio-desligado`); o teste `tests/piloto-2026-12-09.test.js` falha se `LEGAL_DRAFT` for `false` com algum `[PREENCHER` no texto.
- [ ] Decidir com o advogado as questões de `docs/25-production-readiness.md` (retenção de logs, anotações internas na exportação, denúncias de usuários excluídos, dados sensíveis na carteira).
- [ ] Reconfirmar o IPREM do ano nas fontes oficiais.
- [ ] Plano do Supabase: o gratuito pausa por inatividade e não tem backup diário; para público, considere o Pro.
- [ ] Monitor de uptime em `/api/health` (ex.: UptimeRobot).
- [ ] Backup: `npm run db:backup` e `npm run storage:backup` apontando para produção (só leitura; ver docs/28) e **um teste de restauração**.

## 6. Smoke test pós-deploy

1. `https://<domínio>/api/health` → `{"ok":true}`.
2. Landing abre; links Privacidade e Termos no rodapé funcionam.
3. Criar conta (com "Tenho 18 anos ou mais") → onboarding → jornada criada → abrir uma missão.
4. Sair → "Esqueci minha senha" → e-mail chega → link abre → nova senha funciona.
5. Documentos: aceitar o consentimento, enviar um PDF, abrir, excluir; em Documentos → Privacidade, revogar o consentimento.
6. Perfil: baixar os dados; excluir a conta de teste.
7. Admin (`#/admin`): alunos, status da IA, eventos; abrir **Radar** e **Moderação** no menu do painel.
8. Coleta agendada: `curl -H "Authorization: Bearer $CRON_SECRET" https://<domínio>/api/cron/radar` responde `{"ok":true,...}`; em **Status**, o Radar não aparece como desligado.
9. No Supabase de produção, a conta de teste apareceu e depois sumiu.
