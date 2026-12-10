import { app, h, mount, ui, type View } from "../../apps/runtime";

type Observation = Record<string, unknown> & { period: string; sv: string; figure: string | number; svDesc: string; sd_value: string };
type Statistics = { title: string; table: string; total: number; results: Observation[]; source: string; notes: string[] };

const labels = {
  en: { title: "Building business statistics", period: "Period", indicator: "Indicator", group: "Group", figure: "Figure", notes: "Source and notes", empty: "No observations match this request.", rows: (range: string, total: number) => `${range} of ${total} observations` },
  tc: { title: "建造及地產業統計數字", period: "統計期", indicator: "指標", group: "組別", figure: "數值", notes: "資料來源及備註", empty: "沒有符合條件的統計數字。", rows: (range: string, total: number) => `${range}（共 ${total} 項）` },
  sc: { title: "建造及地产业统计数字", period: "统计期", indicator: "指标", group: "组别", figure: "数值", notes: "资料来源及备注", empty: "没有符合条件的统计数字。", rows: (range: string, total: number) => `${range}（共 ${total} 项）` },
};

function statistics(view: View) {
  const copy = labels[app.lang];
  if (view.status === "loading") return [ui.header({ badge: "C&SD", title: copy.title }), ui.skeleton(4)];
  const data = view.data as Statistics | undefined;
  if (!data || !Array.isArray(data.results)) return ui.empty(copy.empty);

  const number = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 20 });
  const rows = data.results.map((row) => ({
    [copy.period]: row.period,
    [copy.indicator]: row.sv,
    [copy.group]: Object.entries(row).filter(([key, value]) => key.endsWith("Desc") && key !== "svDesc" && value).map(([, value]) => value).join(" · "),
    [copy.figure]: [typeof row.figure === "number" ? number.format(row.figure) : row.figure || "—", row.svDesc, row.sd_value].filter(Boolean).join(" "),
  }));
  const offset = Number(view.input.offset ?? 0);
  const range = rows.length ? `${offset + 1}–${offset + rows.length}` : "0";
  return [
    ui.header({ badge: "C&SD", title: data.title || copy.title, subtitle: [data.table, copy.rows(range, data.total)].join(" · "), actions: [ui.refreshButton()] }),
    rows.length ? ui.table(rows, [copy.period, copy.indicator, copy.group, copy.figure], rows.length) : ui.empty(copy.empty),
    data.source || data.notes?.length ? h("details", { class: "more" }, h("summary", null, copy.notes),
      data.source ? h("p", { class: "prose" }, data.source.replaceAll("&amp;", "&")) : null,
      data.notes?.length ? h("ul", { class: "prose" }, data.notes.map((note) => h("li", null, note))) : null) : null,
  ];
}

mount({ accent: "#1d4ed8", render: statistics });
