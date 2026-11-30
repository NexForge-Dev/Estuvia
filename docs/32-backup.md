# 32 — Backup e restauração

**Cópia diária automática** (tarefa do Windows "Estuvia Backup", 12:30; se o computador estiver desligado, roda quando ligar). Só lê a produção.

| Passo | O que acontece |
|---|---|
| 1. Banco | Lê todas as tabelas de entidades (a tabela antiga `estuvia_state` fica de fora: o servidor não a usa mais) |
| 2. Restauração | Aplica as migrations e a cópia num Postgres isolado, em memória, e compara linhas, conteúdo, versão e ordem |
| 3. Arquivos | Copia os buckets; só baixa o que mudou. Os documentos continuam cifrados |
| 4. Gravação | `%LOCALAPPDATA%\Estuvia\backups\copia-<data>`; relê do disco, confere os hashes e restaura de novo |
| 5. Limpeza | Apaga cópias com mais de 30 dias, mantendo sempre as 3 mais novas. Se os dados caírem de repente, não apaga nada |

Se algo falhar, aparece um aviso do Windows. Registro em `backup.log`; último resultado em `backups\ultima-execucao.json`.

## Instalar

1. `powershell -ExecutionPolicy Bypass -File scripts\backup\instalar.ps1`
2. No Supabase (projeto de produção): Settings → API Keys → criar uma chave **secret** só para isto, chamada `backup`. Assim ela pode ser revogada sem derrubar o site.
3. Colar a chave em `%LOCALAPPDATA%\Estuvia\backup.env` e salvar.
4. Primeira cópia: `schtasks /run /tn "Estuvia Backup"`.

## Restaurar

1. `npm run backup:restore -- --saida C:\restauracao` confere a cópia mais nova e gera `restaurar.sql` e a pasta `arquivos`. Não toca em banco nenhum.
2. Criar um projeto Supabase **novo e vazio** e aplicar as migrations `0001` a `0004`.
3. `psql "<conexão do projeto novo>" -v ON_ERROR_STOP=1 -f restaurar.sql`. O SQL para sem mudar nada se já houver usuários.
4. Enviar cada pasta de `arquivos` ao bucket privado de mesmo nome.
5. Apontar o servidor para o projeto novo com a **mesma `DOCUMENTS_KEY`**.

## Ensaio de restauração (P0-03 do relatório de 30/11)

Fazer uma vez antes do beta, depois que o backup diário voltar a rodar (P0-02), e repetir a cada trimestre.

1. Rodar os passos 1 a 4 de **Restaurar** num projeto Supabase descartável (nome `estuvia-ensaio-<data>`, região eu-west-1).
2. A cópia traz a marcação `ambiente: "production"` (tabela `estuvia_meta`), e o servidor local recusa um banco de produção. No SQL Editor **do projeto descartável** (nunca no de produção): `update estuvia_meta set ambiente = 'development', data = jsonb_set(data, '{ambiente}', '"development"') where id = 'main';`. Confira com `npm run db:env -- status`.
3. Subir o app local apontando para ele: `.env` com `SUPABASE_URL` e `SUPABASE_SECRET_KEY` do projeto descartável e a mesma `DOCUMENTS_KEY` da produção; `npm start`.
4. Conferir com uma conta real (com autorização do aluno ou a conta da própria equipe): o login entra, a jornada mostra a mesma rodada e o mesmo progresso da produção, e um documento enviado abre.
5. Apagar o projeto descartável no mesmo dia: ele tem dados pessoais.
6. Registrar abaixo.

| Data | Cópia usada | Quem fez | Login | Jornada igual | Documento abre | Tempo total |
|---|---|---|---|---|---|---|
| | | | | | | |

## Limites

- A `DOCUMENTS_KEY` **não** está na cópia. Sem ela, os documentos dos alunos não abrem: guarde-a num gerenciador de senhas.
- As cópias ficam num só computador. Uma segunda cópia fora dele (disco externo cifrado) ainda depende da equipe.
- As cópias têm dados pessoais e não são cifradas; a pasta só abre na conta do Windows que a criou.
- Uma conta excluída some das cópias em até 30 dias, desde que as cópias diárias continuem rodando. O prazo precisa constar da política de privacidade.
- O envio a um projeto Supabase real (passos 2 a 5) ainda não foi ensaiado; o SQL é o mesmo que a conferência executa todo dia.
