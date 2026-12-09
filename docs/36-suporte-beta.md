# 36 — Runbook de suporte do beta fechado

Para quem atende os alunos no beta (a partir de 15/12/2026). Cada procedimento diz **quando usar**, **o passo a passo** e **o que registrar**. O que ainda não foi testado em produção está marcado.

Antes do primeiro atendimento, confira em `GET /api/content/app`: `convite: true` e o e-mail no campo `suporte` (P0-04).

## 1. "Esqueci a minha senha" (sem e-mail transacional)

**Por quê:** sem domínio e sem Resend, `/api/auth/forgot-password` responde 503 em produção. Até o P1-02, quem recupera a senha é o suporte.

**Pré-requisito:** `ALLOWED_ORIGIN` definido na Vercel (Production) com a URL do app (`https://estuvia-pi.vercel.app`). Sem ele, o botão responde "Defina ALLOWED_ORIGIN no servidor para gerar o link".

1. **Confirme a identidade.** O pedido precisa vir do contato que a pessoa usou no convite (o mesmo e-mail ou o mesmo WhatsApp). Pedido de outro canal: peça para escrever do e-mail da conta. Nunca gere o link para terceiros ("é a conta da minha filha").
2. Entre no painel: `#/admin` → **Alunos** → busque pelo e-mail → abra a ficha (`#/admin/aluno/<id>`).
3. Clique em **Gerar link de nova senha** e digite **a sua** senha de administrador.
4. Copie o link na hora: ele aparece uma vez só, vale **1 hora** e funciona **uma vez**.
5. Envie o link **só para o contato confirmado no passo 1**, nunca num grupo.
6. Peça para a pessoa abrir o link e escolher a nova senha. Ela precisa estar **deslogada** nesse navegador: logado, o link leva para o início.
7. A senha antiga continua valendo até o link ser usado. Se a pessoa não usou o link em 1 hora, gere outro.

**Registro:** a ação fica no log como "Admin gerou link de nova senha" (`#/admin/eventos`). Anote na ficha do aluno (campo **Anotações**): data, canal do pedido e como confirmou a identidade.

**Não funciona para:** conta suspensa (reative antes) e a conta do administrador (a senha dele é trocada em `ADMIN_PASSWORD` na Vercel + Redeploy).

**Teste em produção (critério do P0-07):** _ainda não feito_. Faça uma vez com uma conta de teste criada com um código de convite: gerar o link, abrir numa janela anônima, trocar a senha, entrar com a nova e excluir a conta de teste. Anote aqui a data e quem testou.

| Data | Quem testou | Resultado |
|---|---|---|
| 09/12/2026 | Claude, servidor **local** (base JSON isolada, sem Resend), conta de teste | OK: senha do admin errada → 403; link gerado (válido 60 min) → 200; nova senha pelo link → 200; o mesmo link de novo → 400 (uso único); login com a senha antiga → 401; com a nova → 200. **Falta o teste em produção** (com `ALLOWED_ORIGIN` e uma conta criada por convite). |
| | | |

## 2. "Alguém pode ter entrado na minha conta"

1. Confirme a identidade (seção 1, passo 1).
2. Ficha do aluno → **Encerrar sessões**. Todos os aparelhos saem.
3. Gere um link de nova senha (seção 1) e envie pelo contato confirmado.
4. Em `#/admin/eventos`, filtre pelo e-mail e veja logins de IPs ou aparelhos estranhos. Anote na ficha.

## 3. Conta, dados e exclusão (LGPD)

- **Baixar meus dados:** a própria pessoa faz em **Perfil → Baixar meus dados**. O suporte só orienta.
- **Excluir a conta:** **Perfil → Excluir minha conta**. Some da base na hora. Nas cópias de backup, some em até 30 dias (docs/32).
- **Pedido por e-mail de quem não consegue entrar:** recupere o acesso (seção 1) e oriente a pessoa a excluir pelo perfil. Não exclua pela base sem registrar o pedido por escrito.

## 4. Convites

- O código vai no link `#/cadastro/<código>` ou no campo "Código de convite" do cadastro.
- Para trocar ou revogar um código: edite `INVITE_CODES` na Vercel (vírgula entre códigos, 8 ou mais caracteres) e faça **Redeploy**. Quem já tem conta não é afetado.

## 5. Acompanhamento diário do beta

| O quê | Onde | Normal |
|---|---|---|
| Saúde | `#/admin/status` | Tudo verde; Radar e coletor sem aviso |
| Backup | `%LOCALAPPDATA%\Estuvia\backups\ultima-execucao.json` | `ok: true` com a data de hoje |
| Coletor do DUA | `#/admin/status` → Coletor | Última importação com menos de 24 h |
| Erros | `#/admin/logs` | Nenhum 5xx novo |
| Moderação | `#/comunidade/moderacao` | Fila vazia ou atendida no mesmo dia |

Se algo não estiver normal: anote o horário e o que aparece na tela e avise o time de desenvolvimento antes de mexer em variáveis ou na base.
