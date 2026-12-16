const groups = {
  notFollowingBack: {
    label: "나만 팔로우",
    description: "나는 팔로우하지만 상대는 나를 팔로우하지 않는 계정",
    accounts: [
      ["sample_bada", "바다 사진 기록"],
      ["example_creator", "가상 크리에이터 · 팔로워 12,400"],
      ["sample_weekend", "주말 산책 기록"],
    ],
  },
  mutual: {
    label: "맞팔",
    description: "나와 상대가 서로 팔로우하는 계정",
    accounts: [
      ["sample_haneul", "하늘의 일상"],
      ["sample_mandu", "만두 관찰일지"],
    ],
  },
  fans: {
    label: "나를 팔로우",
    description: "상대는 나를 팔로우하지만 나는 팔로우하지 않는 계정",
    accounts: [
      ["sample_morning", "아침 기록"],
      ["sample_bookcase", "책장 사이"],
    ],
  },
  influencers: {
    label: "인플루언서",
    description: "‘나만 팔로우’ 중 인증 계정이거나 팔로워 10,000명 이상인 계정",
    accounts: [["example_creator", "가상 크리에이터 · 팔로워 12,400"]],
  },
};

const tabs = [...document.querySelectorAll('[role="tab"]')];
const panel = document.querySelector("#sample-panel");
const description = document.querySelector("#sample-description");
const list = document.querySelector("#sample-list");

function selectTab(tab, focus = false) {
  const group = groups[tab.dataset.group];
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute("aria-selected", String(selected));
    item.tabIndex = selected ? 0 : -1;
  }
  panel.setAttribute("aria-labelledby", tab.id);
  description.textContent = group.description;
  list.replaceChildren(
    ...group.accounts.map(([username, detail]) => {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      const meta = document.createElement("span");
      name.textContent = `@${username}`;
      meta.textContent = detail;
      item.append(name, meta);
      return item;
    }),
  );
  if (focus) tab.focus();
}

for (const tab of tabs) {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    const current = tabs.indexOf(tab);
    const target =
      event.key === "ArrowRight" ? tabs[(current + 1) % tabs.length]
      : event.key === "ArrowLeft" ? tabs[(current - 1 + tabs.length) % tabs.length]
      : event.key === "Home" ? tabs[0]
      : event.key === "End" ? tabs.at(-1)
      : null;
    if (target) {
      event.preventDefault();
      selectTab(target, true);
    }
  });
}

selectTab(tabs[0]);
