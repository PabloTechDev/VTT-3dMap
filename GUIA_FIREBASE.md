# Guia: colocar o JoJo VTT online (Firebase)

Tempo: uns 20 minutos. Tudo no plano gratuito (Spark). Você vai mexer em **1 arquivo seu** (`firebase-config.js`) e colar **1 texto** no console do Firebase (as regras).

> ## Novo: painel (index.html) e lista de campanhas
> O site agora abre em `index.html` (página inicial + painel com **Campanhas** e **Personagens**). O mapa continua em `mapa3d.html`. Para a lista de campanhas funcionar entre aparelhos, republique as regras do **passo 4** (entrou o nó `userRooms`, no começo). Sem isso o painel ainda funciona, mas só lembra as campanhas neste navegador.
> Na **Vercel**, adicione o endereço do site (ex.: `seu-projeto.vercel.app`) em **Authentication → Configurações → Domínios autorizados**, senão o login do Google dá erro de domínio.
>
> ## Já tinha o projeto funcionando com a versão anônima? Só faça estas 3 coisas
> O mapa agora usa **conta (login)** em vez de login anônimo. No console do Firebase:
> 1. **Authentication → Sign-in method**: ative **E-mail/senha** e **Google** (passo 2). Pode desativar o **Anônimo**.
> 2. **Realtime Database → Regras**: apague tudo e cole as regras novas do **passo 4** (entrou o nó `requests`, dos pedidos de contato) → **Publicar**.
> 3. Salas e jogadores antigos (criados com login anônimo) não valem mais: apague o nó `rooms` (lixeira, em Realtime Database → Dados) e crie uma sala nova.
>
> O `firebase-config.js` continua igual (os dados do seu projeto já estão nele). Os passos 1, 3, 5, 6 e 8 você já fez; pule para o 7 para testar.

Arquivos do projeto (todos na mesma pasta): `index.html`, `portal.css`, `portal.js`, `mapa3d.html`, `mapa3d.css`, `mapa3d.js`, `firebase-config.js`, e a pasta `audio/` com o toque (`audio/ringtone.mp4`).

---

## 1. Criar o projeto
1. Entre em https://console.firebase.google.com com sua conta Google.
2. Clique em **Criar um projeto** (ou "Adicionar projeto").
3. Nome: `jojo-vtt` (qualquer um). Continue.
4. Google Analytics: pode **desativar**. Clique em **Criar projeto** e espere terminar.

## 2. Ligar o login por conta (e-mail/senha e Google)
1. No menu da esquerda: **Build (Criação) → Authentication**. Clique em **Vamos começar**.
2. Aba **Sign-in method** → escolha **E-mail/senha** → ative a primeira chave (**E-mail/senha**; a de "link por e-mail" pode ficar desligada) → **Salvar**.
3. Ainda em **Sign-in method** → **Adicionar novo provedor** → **Google** → ative → escolha seu e-mail em **E-mail de suporte do projeto** → **Salvar**.
4. (Opcional) O provedor **Anônimo**, se estiver ligado, pode ser desativado: o mapa não usa mais.

Como funciona agora: **todo mundo (mestre e jogadores) entra com uma conta**. A conta é fixa, então o personagem, o número de telefone fictício, os contatos, a galeria e as notas de cada pessoa **voltam sempre iguais**, mesmo fechando a aba, trocando de aparelho ou de navegador. Uma mesma conta pode entrar em várias salas (várias campanhas): em cada sala ela tem seus próprios dados (outro número, outros contatos, outra galeria).

## 3. Criar o banco (Realtime Database)
1. Menu: **Build → Realtime Database** → **Criar banco de dados**.
2. Local: pode ser **Estados Unidos (us-central1)** (funciona bem no Brasil).
3. Modo de segurança: escolha **Modo bloqueado** (vamos colar as regras no passo 4).
4. Anote o endereço que aparece no topo da tela do banco, parecido com `https://jojo-vtt-default-rtdb.firebaseio.com` (ou `...firebasedatabase.app`). **Você vai usar no passo 5.**

## 4. Colar as regras de segurança
1. Ainda no Realtime Database, abra a aba **Regras**.
2. **Apague tudo** e cole exatamente isto:

```json
{
  "rules": {
    "userRooms": {
      "$uid": {
        ".read": "auth != null && $uid === auth.uid",
        ".write": "auth != null && $uid === auth.uid"
      }
    },
    "rooms": {
      "$room": {
        ".read": "auth != null",
        "meta": {
          ".write": "auth != null && (!data.exists() || data.child('master').val() === auth.uid)"
        },
        "state": {
          ".write": "auth != null && root.child('rooms').child($room).child('meta').child('master').val() === auth.uid"
        },
        "cam": {
          ".write": "auth != null && root.child('rooms').child($room).child('meta').child('master').val() === auth.uid"
        },
        "cars": {
          ".write": "auth != null && root.child('rooms').child($room).child('meta').child('master').val() === auth.uid"
        },
        "images": {
          ".write": "auth != null && root.child('rooms').child($room).child('meta').child('master').val() === auth.uid"
        },
        "players": {
          "$uid": {
            ".write": "auth != null && $uid === auth.uid"
          }
        },
        "phones": {
          "$uid": {
            ".write": "auth != null && (root.child('rooms').child($room).child('meta').child('master').val() === auth.uid || (!data.exists() && $uid === auth.uid))"
          }
        },
        "phoneData": {
          "$uid": {
            ".write": "auth != null && $uid === auth.uid"
          }
        },
        "numbers": {
          "$n": {
            ".write": "auth != null && (!data.exists() || data.val() === auth.uid)"
          }
        },
        "requests": {
          "$to": {
            "$from": {
              ".write": "auth != null && ($to === auth.uid || ($from === auth.uid && !data.exists()))",
              ".validate": "newData.hasChildren(['status']) && (newData.child('status').val() === 'pending' || $to === auth.uid)"
            }
          }
        },
        "chats": {
          "$c": {
            ".write": "auth != null && $c.contains(auth.uid)"
          }
        },
        "inbox": {
          "$uid": {
            ".write": "auth != null"
          }
        },
        "calls": {
          "$id": {
            ".write": "auth != null"
          }
        }
      }
    }
  }
}
```
3. Clique em **Publicar**.

O que mudou em relação à versão anterior: entrou o nó **`requests`** (pedidos de contato). Quem pede só consegue criar o pedido uma vez; só a pessoa que recebeu pode aceitar ou recusar. O resto é igual.

Importante: sem esse passo o mapa não consegue gravar nada. Se a sala não for criada, ou o pedido de contato falhar ("Falha ao enviar o pedido"), é aqui que está o problema.

## 5. Pegar a configuração e colar no `firebase-config.js`
1. Clique na **engrenagem** (ao lado de "Visão geral do projeto") → **Configurações do projeto**.
2. Role até **Seus aplicativos** → clique no ícone **`</>` (Web)**.
3. Apelido: `jojo-vtt-web`. **Não** marque "Firebase Hosting" agora. Clique em **Registrar app**.
4. Vai aparecer um bloco `const firebaseConfig = { apiKey: "...", authDomain: "...", ... }`.
5. Abra o arquivo **`firebase-config.js`** do projeto e copie cada valor para o campo correspondente:

```js
window.JOJO_FIREBASE = {
  apiKey: "COLE_AQUI",
  authDomain: "COLE_AQUI",
  databaseURL: "COLE_AQUI",   // o endereço do passo 3 (se não aparecer no bloco, adicione você)
  projectId: "COLE_AQUI",
  appId: "COLE_AQUI",
};
```
Atenção: o campo **`databaseURL`** às vezes não aparece no bloco do console. Use o endereço que você anotou no passo 3, **com** `https://`.

A `apiKey` do Firebase pode ficar no site; quem protege os dados são as regras do passo 4 e o login por conta.

(Se você já preencheu o `firebase-config.js` na versão anterior, ele continua valendo: não precisa mexer.)

## 6. Colocar o toque do celular
1. Na pasta do projeto, crie a pasta **`audio`**.
2. Coloque seu MP4 lá com o nome **`ringtone.mp4`** (fica `audio/ringtone.mp4`).
Se o nome for outro, troque a constante `RINGTONE_SRC` no começo da seção 12c do `mapa3d.js`.

## 7. Testar no seu computador (Live Server)
1. Abra `mapa3d.html` com o Live Server. Abra a seção **Sala online** na barra esquerda: o aviso de "Firebase ainda não configurado" deve **sumir** e aparecer o formulário de **login**.
2. Faça login: digite e-mail e senha e clique em **Criar conta** (na primeira vez) ou **Entrar**; também dá para usar **Entrar com o Google**. Depois do login aparece **Conta: seu-email** e o botão **Criar sala online**.
3. Clique em **Criar sala online**. Aparece um **código de 6 letras** (ex.: `K7X2QM`) e o botão **Copiar link para os jogadores**. Se você recarregar a página (e continuar logado), a sala volta sozinha.
4. Abra uma **janela anônima** do navegador, cole o link (termina com `?view=players&room=CODIGO`). Aparece **Entrar na conta**: crie outra conta (outro e-mail) ou entre com o Google, digite o nome do personagem e clique em **Entrar**. Esse é o jogador.
5. De volta ao mapa do mestre, o jogador deve aparecer em **Jogadores conectados**, e a seção **Celulares dos jogadores** mostra o celular dele (bateria, "quebrado").
6. **Persistência:** feche a aba do jogador e abra o link de novo. Ele deve voltar **direto para a mesa**, com o **mesmo número**, contatos e fotos. (Se você usou janela anônima, o navegador esquece o login ao fechar a janela; numa janela normal ele lembra.)
7. **Pedido de contato:** com um **segundo jogador** em outro navegador/aparelho, no LilZap do primeiro toque em **+ Adicionar contato** e digite o **número do outro** (aparece ao lado do título "LilZap"). No celular do outro aparece um **selo vermelho** no ícone do LilZap e, dentro do app, a **Solicitação de contato** (só o número, mais as mensagens que a pessoa já mandou). Ele pode **Aceitar** (e dar um nome ao contato) ou **Recusar**.

## 8. Colocar online para os amigos entrarem (hospedagem)
O Live Server só funciona no seu computador. Para os jogadores acessarem de casa, o site precisa estar na internet. Duas opções:

**Opção A (mais fácil): Netlify Drop**
1. Entre em https://app.netlify.com/drop e arraste a **pasta do projeto inteira**.
2. Você recebe um endereço (ex.: `https://nome-aleatorio.netlify.app`).
3. No Firebase: **Authentication → Settings (Configurações) → Domínios autorizados → Adicionar domínio** e cole `nome-aleatorio.netlify.app`. (Sem isso o login, principalmente o do Google, dá erro de domínio não autorizado. `localhost` já vem autorizado.)
4. O link da sala copiado pelo mestre já vem com esse endereço (abra o mapa **pelo endereço do Netlify** ao mestrar, não pelo Live Server, para o link sair certo).

**Opção B: Firebase Hosting** (mesma conta)
1. Instale o Node.js (nodejs.org). No terminal: `npm install -g firebase-tools` e `firebase login`.
2. Na pasta do projeto: `firebase init hosting` → escolha seu projeto; pasta pública: `.` (ponto); *single-page app*: **Não**; **não sobrescreva** o `mapa3d.html`.
3. `firebase deploy`. O endereço sai como `https://SEU-PROJETO.web.app` (já é domínio autorizado).

**A ligação de voz exige HTTPS** (Netlify e Firebase Hosting já são). No Live Server (localhost) também funciona.

## 9. Como é o uso na mesa
- Mestre: abra o mapa pelo endereço hospedado → **Sala online → entre com a sua conta → Criar sala online** → **Copiar link** → mande no grupo. A sala volta sozinha se você recarregar a página (neste mesmo navegador, logado na mesma conta).
- Jogadores: abrem o link, **entram na conta** (e-mail/senha ou Google), digitam o nome do personagem e entram; veem só a **visão dos jogadores** (câmera que você define, câmera do carro etc.) e têm o **celular** próprio. Nas próximas vezes o navegador lembra a conta e o link leva **direto** para a mesa.
- Mestre controla: **Celulares dos jogadores** → bateria (0 a 100%) e **Celular quebrado**. Bateria 0 = tela preta (não liga nem recebe ligação). Quebrado = tela falhando/piscando.
- Contatos: **LilZap → + Adicionar contato** manda uma **solicitação**. Quem pediu já pode mandar mensagem (fica "Aguardando aceitar"), mas **só ligar depois que o outro aceitar**. Quem recebeu vê o número e as mensagens e escolhe **Aceitar** ou **Recusar**. Se recusar, quem pediu fica bloqueado (não manda mais mensagem nem pede de novo). Se os dois se adicionarem ao mesmo tempo, aceita sozinho.
- Ligações: **LilZap → contato aceito → 📞**. O outro jogador vê a chamada e ouve o toque; ao atender, abre o microfone (o navegador pede permissão) e os dois conversam. Só toca para quem tem a pessoa nos contatos. Contatos de brincadeira (Mãe, Tio do Pavê...) tocam e dizem que não atendem.
- Spotifai: cole um link do YouTube; há pausar/play e voltar/avançar 10 s.

## Problemas comuns
- **"Esse tipo de login não está ativado no Firebase"**: faltou ativar **E-mail/senha** (ou **Google**) no passo 2.
- **"Este endereço não está autorizado"** ao entrar com o Google: adicione o domínio em Authentication → Configurações → Domínios autorizados.
- **"E-mail ou senha incorretos"**: confira os dois. Se for a primeira vez, use **Criar conta**. Dá para redefinir pela opção **Esqueci a senha** (chega um e-mail).
- **Login do Google não abre**: o navegador bloqueou o pop-up. Libere pop-ups para o site.
- **"Falha ao enviar o pedido"** ao adicionar contato: as regras novas (passo 4, nó `requests`) não foram publicadas.
- **Mudou o número ou o perfil**: entrou com outra conta (outro e-mail), ou numa janela anônima. O perfil é da conta + sala. Entre com a mesma conta.
- **"Sala não encontrada"**: código digitado errado, ou a sala foi encerrada.
- **Nada acontece ao criar a sala / erro de permissão**: as regras do passo 4 não foram publicadas ou estão com erro. Confira também se você está logado (a seção Sala online mostra "Conta: ...").
- **Erro de domínio não autorizado**: adicione o domínio em Authentication → Configurações → Domínios autorizados (passo 8).
- **Sem som de toque**: o navegador só toca depois de o jogador ter clicado em algo na página (o botão Entrar já conta) e o arquivo precisa estar em `audio/ringtone.mp4`.
- **Sem voz**: o jogador precisa permitir o microfone. Em algumas redes (4G corporativo, firewalls) a conexão direta não fecha; o chat continua funcionando.
- **Vídeo do Spotifai não toca**: alguns vídeos do YouTube bloqueiam reprodução em outros sites. Tente outro link.
- **Limites do plano grátis**: bastam para uma mesa (100 conexões simultâneas, 1 GB armazenado, 10 GB/mês de download). Fotos do celular são miniaturas pequenas (máx. 6 por jogador) para poupar espaço.

## Se quiser apagar tudo depois
No mapa: **Encerrar sala** apaga os dados da sala. No console: Realtime Database → botão de lixeira no nó `rooms`.
