# Painel Pessoal

Um app pessoal (PWA) com **lembretes**, **anotações** e **lista de compras**. Abre no navegador, pode ser instalado na tela inicial do celular e funciona offline.

## O que tem

- **Início:** resumo do dia, próximos lembretes e anotações recentes.
- **Lembretes:** título, data, hora, observação e repetição (todo dia, toda semana, todo mês). Também dá para criar sem data e hora (marque "Sem data e hora"): ele fica na lista, sem aviso. Marque como concluído com um toque. Os que repetem avançam para a próxima data.
- **Anotações:** criar, editar, excluir e buscar (a busca ignora acentos).
- **Compras:** tudo que falta comprar numa lista só. Marque o que já comprou (fica riscado no fim da lista) e depois tire os comprados. O botão "Adicionar recorrentes" abre os itens que você compra sempre: um toque põe na lista, ou "Pôr todos na lista". Itens já usados aparecem como sugestão ao digitar.
- **Configurações:** ativar e testar notificações, exportar e importar uma cópia de segurança (.json).
- Tema claro e escuro, seguindo o aparelho.
- Atalhos no ícone do app instalado: "Novo lembrete" e "Nova anotação".

## Onde ficam os dados

Tudo fica **só no aparelho**, no IndexedDB do navegador. Nada vai para este repositório nem para outro servidor, então o repositório pode ser público sem expor nada seu.

Consequências:
- Cada aparelho/navegador tem os próprios dados (não sincroniza sozinho).
- Limpar os dados do site no navegador apaga tudo. Use **Exportar** de vez em quando.

## Sobre as notificações (leia isto)

Lembretes na web não são tão confiáveis quanto num app nativo:

- **Com o app aberto** (ou em segundo plano recente), o aviso chega na hora.
- **Com o app fechado**, o navegador normalmente não deixa a página rodar. No Chrome/Edge do Android, com o app **instalado**, ele tenta verificar em segundo plano (Periodic Background Sync), mas é o navegador que decide quando, em geral de tempos em tempos e não no minuto exato.
- Ao abrir o app, os lembretes vencidos nas últimas 12 horas que ainda não avisaram são notificados.
- **iPhone/iPad:** notificações só funcionam com o app instalado na tela de início (iOS 16.4 ou mais novo).

Para um lembrete que não pode falhar, use também o alarme do celular.

## Publicar no GitHub Pages

1. O repositório precisa ser **público** (no plano gratuito, o Pages só funciona em repositório público).
2. Em **Settings → Pages**, em *Build and deployment*, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`, e salve.
3. Em um ou dois minutos o app fica em `https://<seu-usuario>.github.io/painel-pessoal/`.

## Instalar no celular

- **Android (Chrome):** abra o link, menu ⋮ → **Instalar app** (ou "Adicionar à tela inicial").
- **iPhone (Safari):** abra o link, botão Compartilhar → **Adicionar à Tela de Início**.

## Estrutura

```
index.html            página e diálogos
styles.css            visual (claro/escuro)
db.js                 acesso ao IndexedDB
app.js                lógica do app
sw.js                 service worker (offline, notificações, verificação em segundo plano)
manifest.webmanifest  dados de instalação do PWA
icons/                ícones
```

Sem build e sem dependências: é só HTML, CSS e JavaScript.

## Atualizando o app

Ao mudar qualquer arquivo, aumente a versão em `CACHE` no `sw.js` (por exemplo `painel-pessoal-v2`). Assim o celular baixa a versão nova em vez de continuar usando a guardada no cache.

## Testar localmente

```
python3 -m http.server 8080
```

Depois abra `http://localhost:8080`. O service worker funciona em `localhost` sem HTTPS.
