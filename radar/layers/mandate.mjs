// A paper allocation can consume a ranked list or run independently from a static selection.
export default {
  provides: "allocation",
  async run({ market, options, inputs }) {
    const ids = options.fixed ?? inputs.ideas?.stocks.map((x) => x.id);
    if (
      !ids?.length ||
      !Number.isInteger(options.maxNames) ||
      options.maxNames < 1 ||
      !(options.cap > 0 && options.cap <= 1)
    )
      throw Error("allocation needs fixed symbols or ideas and valid constraints");
    const basket = [...new Set(ids)]
      .filter((id) => market.prices[id]?.[market.date])
      .slice(0, options.maxNames);
    const weight = Math.min(options.cap, 1 / basket.length);
    return {
      weights: Object.fromEntries(basket.map((id) => [id, weight])),
      cash: Math.max(0, 1 - weight * basket.length),
    };
  },
};
