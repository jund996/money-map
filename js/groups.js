// Category groups for the 트렌드 view: each expense category belongs to one group.
// Defaults come from the category's name; the user can move a category to another group.

export const GROUPS = [
  { id: 'food', name: '식비·외식', re: /식비|외식|점심|아침|저녁|배달|카페|커피|간식|식자재|술집|주류|음식|베이커리/ },
  { id: 'home', name: '주거·고정비', re: /관리비|대출|보험|통신|인터넷|구독|공과금|세금|월세|적금|용돈|전기|가스|수도/ },
  { id: 'car', name: '차량·교통', re: /차량|자동차|할부|주유|충전|주차|교통|택시|톨비|하이패스/ },
  { id: 'life', name: '생활', re: /생활|미용|세탁|배송|패션|옷|신발|의료|건강|병원|약국|육아|아이|고양이|반려|식물|잡화/ },
  { id: 'fun', name: '여가·관계', re: /데이트|모임|사회생활|취미|문화|오락|운동|교육|자기개발|도서|경조|선물|회비/ },
  { id: 'trip', name: '여행', re: /여행|항공|숙박|호텔/ },
  { id: 'big', name: '큰 지출', re: /가구|인테리어|전자|가전|사치|신혼|이사/ },
  { id: 'etc', name: '기타', re: null },
];

const ids = new Set(GROUPS.map((g) => g.id));

/** The default group for a category name. */
export function defaultGroup(name = '') {
  for (const g of GROUPS) if (g.re && g.re.test(name)) return g.id;
  return 'etc';
}

/** The group of a category: the user's choice (map: { categoryId: groupId }), or the default from its name. */
export function groupOf(cat, map = {}) {
  if (!cat) return 'etc';
  const chosen = map[cat.id];
  return chosen && ids.has(chosen) ? chosen : defaultGroup(cat.name);
}
