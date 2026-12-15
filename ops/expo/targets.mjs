// Health targets for the exhibition. Hub cards and the status worker both read this.
// `api` is the URL the status worker probes; `url` is where a visitor lands.
export const targets = [
  { id: "neurovector", name: "유로벡터", url: "https://neurovector-sim.forge-lang.org/#/home", api: "https://neurovector-backend.forge-lang.org/health" },
  { id: "forge", name: "포지랭", url: "https://forge-lang.org/play", api: "https://forge-lang.org/" },
  { id: "portfolio", name: "포트폴리오", url: "https://portfolio.helloworld0822.xyz/", api: "https://portfolio.helloworld0822.xyz/" },
  { id: "stackbox", name: "스택박스", url: "https://stackbox.helloworld0822.xyz/", api: "https://stackbox-api.helloworld0822.xyz/health" },
  { id: "chatgend", name: "ChatGend", url: "https://chatgend.helloworld0822.xyz/", api: "https://chatgend-api.helloworld0822.xyz/health" },
  { id: "dayflow", name: "DayFlow", url: "https://dayflow.helloworld0822.xyz/", api: "https://dayflow-api.helloworld0822.xyz/health" },
  { id: "mines", name: "멀티 지뢰찾기", url: "https://mines.helloworld0822.xyz/", api: "https://mines-api.helloworld0822.xyz/" },
  { id: "instadetective", name: "맞팔탐정", url: "https://instadetective.helloworld0822.xyz/", api: "https://instadetective.helloworld0822.xyz/" },
];
