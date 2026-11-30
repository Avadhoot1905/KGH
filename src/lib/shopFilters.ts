import type { ProductFilters } from "@/actions/products";

export type CategoryOption = { id: string; name: string };

export function matchCategoryOption(
  categoryQuery: string,
  categories: CategoryOption[]
): CategoryOption | undefined {
  if (!categoryQuery || categories.length === 0) return undefined;
  const lower = categoryQuery.toLowerCase();

  return (
    categories.find(
      (c) => c.id === categoryQuery || c.name.toLowerCase() === lower
    ) ||
    categories.find(
      (c) =>
        c.name.toLowerCase().includes(lower) ||
        lower.includes(c.name.toLowerCase()) ||
        (lower.includes("air") && c.name.toLowerCase().includes("air"))
    )
  );
}

export function buildShopFiltersFromParams(
  getParam: (key: string) => string | null,
  categories: CategoryOption[]
): { filters: ProductFilters; page: number; matchedCategory?: CategoryOption } {
  const filters: ProductFilters = {};

  const brandsParam = getParam("brands");
  if (brandsParam) {
    const ids = brandsParam.split(",").filter(Boolean);
    if (ids.length > 0) filters.brandIds = ids;
  }

  const typesParam = getParam("types");
  if (typesParam) {
    const ids = typesParam.split(",").filter(Boolean);
    if (ids.length > 0) filters.typeIds = ids;
  }

  const categoryParam = getParam("category") || "";
  const matchedCategory = matchCategoryOption(categoryParam, categories);
  if (matchedCategory) {
    filters.categoryIds = [matchedCategory.id];
  }

  const minParam = getParam("min");
  if (minParam) {
    const minPrice = parseFloat(minParam);
    if (!isNaN(minPrice)) filters.minPrice = minPrice;
  }

  const maxParam = getParam("max");
  if (maxParam) {
    const maxPrice = parseFloat(maxParam);
    if (!isNaN(maxPrice)) filters.maxPrice = maxPrice;
  }

  const queryParam = getParam("q") || getParam("search") || "";
  if (queryParam.trim()) {
    filters.search = queryParam.trim();
  }

  const sortParam = getParam("sort");
  if (sortParam && sortParam !== "relevance") {
    filters.sort = sortParam as ProductFilters["sort"];
  }

  const pageParam = getParam("page");
  const parsedPage = pageParam ? parseInt(pageParam, 10) : 1;
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  return { filters, page, matchedCategory };
}
