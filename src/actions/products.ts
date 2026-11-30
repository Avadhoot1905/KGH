"use server";

import { Prisma } from "@prisma/client";
import { isAdmin } from "@/lib/adminAuth";
import { prisma } from "@/lib/prisma";
import { unstable_cache, revalidatePath, revalidateTag } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import fs from "fs/promises";
import path from "path";

import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

function revalidateCatalogCaches(productId?: string) {
  revalidateTag("products");
  revalidateTag("filter-options");
  revalidateTag("search-index");
  revalidatePath("/mod");
  revalidatePath("/Shop");
  revalidatePath("/");
  if (productId) {
    revalidatePath(`/ProductDetail/${productId}`);
  }
}

// Allowed mime types and maximum file size (5MB)
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

function getS3Client(): { client: S3Client; bucketName: string; cdnUrl: string } {
  const region = process.env.AWS_REGION;
  const bucketName = process.env.AWS_BUCKET_NAME;
  const cdnUrl = process.env.AWS_CDN_URL;

  if (!region || !bucketName || !cdnUrl) {
    throw new Error("Missing required S3/CloudFront configuration");
  }

  // Uses default AWS credential provider chain (e.g. EC2 IAM Role / Instance Metadata)
  const client = new S3Client({
    region,
  });

  return { client, bucketName, cdnUrl: cdnUrl.replace(/\/$/, "") };
}

function validateImageFile(file: File) {
  if (!file || typeof file.arrayBuffer !== "function" || file.size === 0) {
    throw new Error("Invalid file uploaded");
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new Error("File size exceeds 5MB limit");
  }

  if (!file.type || !ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
    throw new Error("Invalid image format. Allowed formats: JPEG, PNG, WEBP, GIF, AVIF");
  }
}

async function deleteS3Image(url: string): Promise<void> {
  if (!url) return;

  try {
    const { client, bucketName, cdnUrl } = getS3Client();

    let key: string | null = null;

    if (url.startsWith(cdnUrl)) {
      key = url.slice(cdnUrl.length).replace(/^\//, "");
    } else if (url.startsWith("/")) {
      key = url.replace(/^\//, "");
    } else {
      try {
        const parsedUrl = new URL(url);
        key = parsedUrl.pathname.replace(/^\//, "");
      } catch {
        key = null;
      }
    }

    if (!key || !key.startsWith("uploads/")) {
      console.warn("Skipping S3 deletion for non-upload key or external URL:", url);
      return;
    }

    await client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      })
    );
  } catch (err) {
    if (process.env.NODE_ENV === "development" && (!process.env.AWS_BUCKET_NAME || !process.env.AWS_CDN_URL)) {
      console.warn("Development mode: skipping S3 deletion as credentials/config are missing.");
      return;
    }
    console.error("Failed to delete S3 image:", err instanceof Error ? err.message : String(err));
    throw new Error("Failed to delete product image from S3 storage");
  }
}

async function uploadImage(file: File, tempIndexOrId: number | string): Promise<string> {
  validateImageFile(file);

  const bytes = Buffer.from(await file.arrayBuffer());
  const sanitizedOriginalName = (file.name || "upload")
    .replace(/[^a-zA-Z0-9_.-]/g, "_")
    .replace(/\.+/g, ".");
  const safeName = `${Date.now()}_${tempIndexOrId}_${sanitizedOriginalName}`;
  const key = `uploads/${safeName}`;

  let s3Config: { client: S3Client; bucketName: string; cdnUrl: string } | null = null;
  try {
    s3Config = getS3Client();
  } catch {
    if (process.env.NODE_ENV === "production") {
      throw new Error("S3 storage configuration error");
    }
  }

  if (s3Config) {
    try {
      await s3Config.client.send(
        new PutObjectCommand({
          Bucket: s3Config.bucketName,
          Key: key,
          Body: bytes,
          ContentType: file.type || "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable",
        })
      );

      return `${s3Config.cdnUrl}/${key}`;
    } catch (s3Err) {
      console.error("S3 upload failed:", s3Err instanceof Error ? s3Err.message : String(s3Err));
      if (process.env.NODE_ENV === "production") {
        throw new Error("Failed to upload product image to S3 storage");
      }
    }
  }

  if (process.env.NODE_ENV !== "production") {
    console.warn("Development fallback: writing upload to local public/uploads directory");
    const uploadsDir = path.join(process.cwd(), "public", "uploads");
    await fs.mkdir(uploadsDir, { recursive: true });
    const filePath = path.join(uploadsDir, safeName);
    await fs.writeFile(filePath, bytes);
    return `/uploads/${safeName}`;
  }

  throw new Error("S3 image upload required in production");
}

export type ProductListItem = {
  id: string;
  name: string;
  price: number;
  description: string;
  quantity: number;
  licenseRequired: boolean;
  tag: string | null;
  averageRating?: number | null;
  totalRating?: number | null;
  totalReviews?: number | null;
  createdAt: Date;
  updatedAt: Date;
  brands: { id: string; name: string }[];
  types: { id: string; name: string }[];
  calibers: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  photos: { id: string; url: string; alt: string | null; isPrimary: boolean; position: number }[];
  relatedProducts?: { id: string; name: string }[];
};

export type ProductFilters = {
  brandIds?: string[];
  typeIds?: string[];
  caliberIds?: string[];
  categoryIds?: string[];
  minPrice?: number;
  maxPrice?: number;
  search?: string;
  tag?: string;
  lowStock?: boolean;
  lowStockThreshold?: number;
  sort?: "PRICE_ASC" | "PRICE_DESC" | "NEWEST" | "RATING_DESC" | "NAME_ASC" | "NAME_DESC" | "OLDEST" | "POPULARITY";
};

export type ProductQuery = {
  filters?: ProductFilters;
  page?: number; // 1-based
  pageSize?: number; // default 20
};

export type PaginatedProducts = {
  items: ProductListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const baseInclude = {
  brands: { select: { id: true, name: true } },
  types: { select: { id: true, name: true } },
  calibers: { select: { id: true, name: true } },
  categories: { select: { id: true, name: true } },
  photos: { select: { id: true, url: true, alt: true, isPrimary: true, position: true }, orderBy: { position: "asc" } },
} as const;

function buildWhere(filters?: ProductFilters): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = {
    removedAt: null,
  };

  if (!filters) return where;

  if (filters.brandIds && filters.brandIds.length > 0) {
    where.brands = { some: { id: { in: filters.brandIds } } };
  }
  if (filters.typeIds && filters.typeIds.length > 0) {
    where.types = { some: { id: { in: filters.typeIds } } };
  }
  if (filters.caliberIds && filters.caliberIds.length > 0) {
    where.calibers = { some: { id: { in: filters.caliberIds } } };
  }
  if (filters.categoryIds && filters.categoryIds.length > 0) {
    where.categories = { some: { id: { in: filters.categoryIds } } };
  }
  if (typeof filters.minPrice === "number" || typeof filters.maxPrice === "number") {
    where.AND = [
      ...(where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []),
      {
        price: {
          gte: typeof filters.minPrice === "number" ? filters.minPrice : undefined,
          lte: typeof filters.maxPrice === "number" ? filters.maxPrice : undefined,
        }
      }
    ];
  }
  // Low stock filter
  if (filters.lowStock) {
    where.quantity = {
      lte: filters.lowStockThreshold ?? 5,
    };
  }
  if (filters.tag) {
    where.tag = { contains: filters.tag, mode: "insensitive" };
  }
  if (filters.search && filters.search.trim().length > 0) {
    const q = filters.search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { brands: { some: { name: { contains: q, mode: "insensitive" } } } },
      { types: { some: { name: { contains: q, mode: "insensitive" } } } },
      { calibers: { some: { name: { contains: q, mode: "insensitive" } } } },
      { categories: { some: { name: { contains: q, mode: "insensitive" } } } },
    ];
  }

  return where;
}

function buildOrder(filters?: ProductFilters): Prisma.ProductOrderByWithRelationInput | undefined {
  if (!filters?.sort) return undefined;
  switch (filters.sort) {
    case "PRICE_ASC":
      return { price: "asc" };
    case "PRICE_DESC":
      return { price: "desc" };
    case "NEWEST":
      return { createdAt: "desc" };
    case "RATING_DESC":
      return { averageRating: "desc" };
    case "NAME_ASC":
      return { name: "asc" };
    case "NAME_DESC":
      return { name: "desc" };
    case "OLDEST":
      return { createdAt: "asc" };
    case "POPULARITY":
      return { totalReviews: "desc" };
    default:
      return undefined;
  }
}

import { getPresignedImageUrl, presignPhotos } from "@/lib/s3Presigner";

async function presignProductListItem<T extends ProductListItem>(product: T): Promise<T> {
  if (!product) return product;
  const presignedPhotos = await presignPhotos(product.photos || []);
  return {
    ...product,
    photos: presignedPhotos,
  };
}

export async function getProducts(query?: ProductQuery): Promise<PaginatedProducts> {
  const filters = query?.filters;
  const page = Math.max(1, query?.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, query?.pageSize ?? 20));
  const cacheKey = JSON.stringify({ filters: filters ?? null, page, pageSize });

  return unstable_cache(
    async () => {
      const where = buildWhere(filters);
      const orderBy = buildOrder(filters) ?? { createdAt: "desc" };
      const skip = (page - 1) * pageSize;
      const take = pageSize;

      try {
        const [total, products] = await Promise.all([
          prisma.product.count({ where }),
          prisma.product.findMany({ where, include: baseInclude, orderBy, skip, take }),
        ]);

        const totalPages = Math.max(1, Math.ceil(total / pageSize));

        const presignedItems = await Promise.all(
          (products as unknown as ProductListItem[]).map((p) => presignProductListItem(p))
        );

        return {
          items: presignedItems,
          total,
          page,
          pageSize,
          totalPages,
        };
      } catch (error) {
        console.warn("Failed to fetch products from database:", error instanceof Error ? error.message : String(error));
        return {
          items: [],
          total: 0,
          page,
          pageSize,
          totalPages: 0,
        };
      }
    },
    ["products-query", cacheKey],
    { revalidate: 120, tags: ["products"] }
  )();
}

// Back-compat wrappers (can be removed after consumers migrate)
export async function getAllProducts(): Promise<ProductListItem[]> {
  const result = await getProducts({ page: 1, pageSize: 100 });
  return result.items;
}

export async function getAdminProducts(): Promise<ProductListItem[]> {
  const products = await prisma.product.findMany({
    where: { removedAt: null },
    include: {
      ...baseInclude,
      relatedProducts: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return Promise.all(
    (products as unknown as ProductListItem[]).map((p) => presignProductListItem(p))
  );
}

export async function getFilteredProducts(filters?: ProductFilters): Promise<ProductListItem[]> {
  const result = await getProducts({ filters, page: 1, pageSize: 50 });
  return result.items;
}

export async function getFilterOptions() {
  return unstable_cache(
    async () => {
      const [brands, types, categories] = await Promise.all([
        prisma.brand.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.type.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
        prisma.category.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ]);
      return { brands, types, categories };
    },
    ["filter-options"],
    { revalidate: 300, tags: ["filter-options"] }
  )();
}

export type FilterOptions = {
  brands: { id: string; name: string }[];
  types: { id: string; name: string }[];
  categories: { id: string; name: string }[];
};

export async function getProductById(productId: string): Promise<ProductListItem | null> {
  if (!productId) return null;
  const product = await prisma.product.findFirst({
    where: { id: productId, removedAt: null },
    include: baseInclude,
  });
  if (!product) return null;
  return presignProductListItem(product as unknown as ProductListItem);
}

// Get related products with full details for a product
export async function getRelatedProductsWithDetails(productId: string): Promise<ProductListItem[]> {
  if (!productId) return [];
  
  try {
    // Query the join table to get related product IDs
    const relatedProductIds: { B: string }[] = await prisma.$queryRaw`
      SELECT "B" FROM "_RelatedProducts" WHERE "A" = ${productId}
    `;
    
    if (!relatedProductIds || relatedProductIds.length === 0) {
      return [];
    }
    
    // Fetch full details of those related products
    const ids = relatedProductIds.map(row => row.B);
    const relatedProducts = await prisma.product.findMany({
      where: {
        id: { in: ids },
        removedAt: null,
      },
      include: baseInclude,
    });
    
    return Promise.all((relatedProducts as unknown as ProductListItem[]).map((p) => presignProductListItem(p)));
  } catch (error) {
    console.error("Error fetching related products:", error);
    return [];
  }
}

// Brute-force search wrapper for Navbar
export async function searchProductsBrute(query: string): Promise<ProductListItem[]> {
  const q = (query || "").trim();
  if (!q) return [];
  const { items } = await getProducts({ filters: { search: q }, page: 1, pageSize: 50 });
  return items;
}

// Lightweight search index for client Fuse.js
export async function getSearchIndex() {
  return unstable_cache(
    async () => {
      const products = await prisma.product.findMany({
        where: { removedAt: null },
        select: {
          id: true,
          name: true,
          price: true,
          brands: { select: { name: true } },
          types: { select: { name: true } },
          categories: { select: { name: true } },
          photos: { select: { url: true, isPrimary: true }, orderBy: { isPrimary: "desc" }, take: 1 },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      return Promise.all(
        products.map(async (p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          brandName: p.brands.map((b) => b.name).join(", ") || null,
          typeName: p.types.map((t) => t.name).join(", ") || null,
          categoryName: p.categories.map((c) => c.name).join(", ") || null,
          photoUrl: p.photos[0]?.url ? await getPresignedImageUrl(p.photos[0].url) : null,
        }))
      );
    },
    ["search-index-cache"],
    { revalidate: 600, tags: ["search-index"] }
  )();
}

// Server action to update a product (admin-only)
export async function updateProductAction(
  productId: string,
  formData: FormData
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const name = (formData.get("name") as string) ?? undefined;
  const description = (formData.get("description") as string) ?? undefined;
  const priceStr = (formData.get("price") as string) ?? undefined;
  const quantityStr = (formData.get("quantity") as string) ?? undefined;
  const licenseRequiredStr = (formData.get("licenseRequired") as string) ?? undefined;
  const hasLicenseField = formData.has("licenseRequired") || formData.has("name");
  const tag = formData.has("tag") ? ((formData.get("tag") as string) || null) : undefined;
  const hasBrand = formData.has("brandName");
  const hasType = formData.has("typeName");
  const hasCaliber = formData.has("caliberName");
  const hasCategory = formData.has("categoryName");
  const brandName = (formData.get("brandName") as string)?.trim() ?? "";
  const rawTypeName = (formData.get("typeName") as string)?.trim() ?? "";
  const typeName = rawTypeName ? formatTypeName(rawTypeName) : "";
  const caliberName = (formData.get("caliberName") as string)?.trim() ?? "";
  const categoryName = (formData.get("categoryName") as string)?.trim() ?? "";
  const relatedProductIds = (formData.get("relatedProductIds") as string) ?? undefined;
  const photoMetaStr = formData.get("photoMeta") as string | null;
  const newPhotoFiles = formData.getAll("photos") as unknown as File[];

  type UpdateData = {
    name?: string;
    description?: string;
    price?: number;
    quantity?: number;
    licenseRequired?: boolean;
    tag?: string | null;
    brands?: { set: Array<{ id: string }> };
    types?: { set: Array<{ id: string }> };
    calibers?: { set: Array<{ id: string }> };
    categories?: { set: Array<{ id: string }> };
    relatedProducts?: { set: Array<{ id: string }> };
  };

  const data: UpdateData = {};
  if (typeof name === "string") data.name = name;
  if (typeof description === "string") data.description = description;
  if (typeof priceStr === "string" && priceStr.trim() !== "") data.price = Number(priceStr);
  if (typeof quantityStr === "string" && quantityStr.trim() !== "") data.quantity = Number(quantityStr);
  if (hasLicenseField) {
    data.licenseRequired = licenseRequiredStr === "on" || licenseRequiredStr === "true";
  }
  if (tag !== undefined) {
    data.tag = tag && tag.trim() !== "" ? tag.trim() : null;
  }

  // Upsert entities in parallel
  const [brand, type, caliber, category] = await Promise.all([
    hasBrand && brandName
      ? prisma.brand.upsert({ where: { name: brandName }, update: {}, create: { name: brandName } })
      : Promise.resolve(null),
    hasType && typeName
      ? prisma.type.upsert({ where: { name: typeName }, update: {}, create: { name: typeName } })
      : Promise.resolve(null),
    hasCaliber && caliberName
      ? prisma.caliber.upsert({ where: { name: caliberName }, update: {}, create: { name: caliberName } })
      : Promise.resolve(null),
    hasCategory && categoryName
      ? prisma.category.upsert({ where: { name: categoryName }, update: {}, create: { name: categoryName } })
      : Promise.resolve(null),
  ]);

  if (hasBrand) data.brands = { set: brand ? [{ id: brand.id }] : [] };
  if (hasType) data.types = { set: type ? [{ id: type.id }] : [] };
  if (hasCaliber) data.calibers = { set: caliber ? [{ id: caliber.id }] : [] };
  if (hasCategory) data.categories = { set: category ? [{ id: category.id }] : [] };

  // Handle related products
  if (relatedProductIds !== undefined) {
    const ids = relatedProductIds ? relatedProductIds.split(",").filter(Boolean) : [];
    data.relatedProducts = {
      set: ids.map(id => ({ id })),
    };
  }

  // Update the basic fields first
  await prisma.product.update({ where: { id: productId }, data });

  // Handle photo updates using photoMeta if present
  if (photoMetaStr) {
    type PhotoMetaItem = {
      id?: string;
      tempIndex?: number;
      isPrimary: boolean;
      position: number;
    };
    let photoMeta: PhotoMetaItem[] = [];
    try {
      photoMeta = JSON.parse(photoMetaStr);
    } catch (e) {
      console.error("Failed to parse photoMeta", e);
    }

    // 1. Upload new photos in parallel (so S3 upload failures abort early without deleting existing images)
    const uploadTasks = photoMeta
      .filter((item): item is PhotoMetaItem & { tempIndex: number } => typeof item.tempIndex === "number")
      .map(async (item) => {
        const file = newPhotoFiles[item.tempIndex];
        if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
          const publicUrl = await uploadImage(file, item.tempIndex);
          return {
            url: publicUrl,
            alt: name || "product image",
            isPrimary: item.isPrimary,
            position: item.position,
            productId,
          };
        }
        return null;
      });

    const [uploadedResults, currentDbPhotos] = await Promise.all([
      Promise.all(uploadTasks),
      prisma.photo.findMany({ where: { productId } }),
    ]);

    const newUploadsToCreate = uploadedResults.filter((r): r is NonNullable<typeof r> => r !== null);

    // 2. Delete removed photos in parallel after successful S3 uploads
    const remainingIds = new Set(photoMeta.map(p => p.id).filter(Boolean) as string[]);
    const deletedPhotos = currentDbPhotos.filter(dbP => !remainingIds.has(dbP.id));
    if (deletedPhotos.length > 0) {
      await Promise.all([
        ...deletedPhotos.map((photo) => deleteS3Image(photo.url)),
        prisma.photo.deleteMany({
          where: { id: { in: deletedPhotos.map(p => p.id) } },
        }),
      ]);
    }

    // 3 & 4. Update existing photos and create newly uploaded photos in parallel
    const dbPhotoUpdates = photoMeta
      .filter((item): item is PhotoMetaItem & { id: string } => Boolean(item.id))
      .map((item) =>
        prisma.photo.update({
          where: { id: item.id },
          data: {
            isPrimary: item.isPrimary,
            position: item.position,
          },
        })
      );

    await Promise.all([
      ...dbPhotoUpdates,
      newUploadsToCreate.length > 0
        ? prisma.photo.createMany({ data: newUploadsToCreate })
        : Promise.resolve(),
    ]);
  } else if (formData.has("existingPhotos") || newPhotoFiles.length > 0) {
    // Fallback/Legacy photo upload logic
    let nextPosition = 0;
    let hasPrimary = false;

    const existingPhotosStr = formData.get("existingPhotos") as string | null;
    let existingPhotos: Array<{ id: string; url: string; isPrimary: boolean; position: number }> = [];
    if (existingPhotosStr) {
      try {
        existingPhotos = JSON.parse(existingPhotosStr);
        nextPosition = existingPhotos.length;
        hasPrimary = existingPhotos.some(p => p.isPrimary);
      } catch (e) {
        console.error("Failed to parse existingPhotos", e);
      }
    }

    const validFiles = newPhotoFiles.filter(
      (file) => file && typeof file === "object" && "arrayBuffer" in file && file.size > 0
    );

    const [uploadedUrls, currentDbPhotos] = await Promise.all([
      Promise.all(validFiles.map((file, i) => uploadImage(file, i))),
      prisma.photo.findMany({ where: { productId } }),
    ]);

    const newUploadsToCreate = uploadedUrls.map((publicUrl) => {
      const isPrimary = !hasPrimary;
      if (isPrimary) hasPrimary = true;
      return {
        url: publicUrl,
        alt: name || "product image",
        isPrimary,
        position: nextPosition++,
        productId,
      };
    });

    const remainingIds = new Set(existingPhotos.map(p => p.id).filter(Boolean));
    const deletedPhotos = currentDbPhotos.filter(dbP => !remainingIds.has(dbP.id));
    
    if (deletedPhotos.length > 0) {
      await Promise.all([
        ...deletedPhotos.map((photo) => deleteS3Image(photo.url)),
        prisma.photo.deleteMany({
          where: { id: { in: deletedPhotos.map(p => p.id) } },
        }),
      ]);
    }

    await Promise.all([
      ...existingPhotos
        .filter((p) => Boolean(p.id))
        .map((p) =>
          prisma.photo.update({
            where: { id: p.id },
            data: { isPrimary: p.isPrimary, position: p.position },
          })
        ),
      newUploadsToCreate.length > 0
        ? prisma.photo.createMany({ data: newUploadsToCreate })
        : Promise.resolve(),
    ]);
  }

  revalidateCatalogCaches(productId);
}

// Delete a product (admin-only)
export async function deleteProductAction(productId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const photos = await prisma.photo.findMany({
    where: { productId },
    select: { url: true },
  });

  await Promise.all([
    ...photos.map((photo) => deleteS3Image(photo.url)),
    prisma.product.update({
      where: { id: productId },
      data: { removedAt: new Date() },
    }),
  ]);

  revalidateCatalogCaches(productId);
}

// Get all products for selectors (admin-only)
export async function getAllProductsForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const products = await prisma.product.findMany({
    where: { removedAt: null },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return products;
}

// Get all brands for autocomplete (admin-only)
export async function getAllBrandsForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const brands = await prisma.brand.findMany({
    select: {
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return brands.map((b: { name: string }) => b.name);
}

// Get all types for autocomplete (admin-only)
export async function getAllTypesForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const types = await prisma.type.findMany({
    select: {
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return types.map((t: { name: string }) => t.name);
}

// Get all calibers for autocomplete (admin-only)
export async function getAllCalibersForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const calibers = await prisma.caliber.findMany({
    select: {
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return calibers.map((c: { name: string }) => c.name);
}

// Get all categories for autocomplete (admin-only)
export async function getAllCategoriesForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const categories = await prisma.category.findMany({
    select: {
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return categories.map((c: { name: string }) => c.name);
}

function splitTags(tagStr: string | null | undefined): string[] {
  if (!tagStr) return [];
  return tagStr
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function formatTypeName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (ch) => ch.toUpperCase());
}

// Get all available tags (including enum values and any custom ones)
export async function getAllTagsForSelector() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const enumTags = ["NEW", "TOP_SELLER", "FEATURED"];

  const customTags = await prisma.product.findMany({
    where: {
      removedAt: null,
      tag: { not: null },
    },
    select: { tag: true },
  });

  const allTags = new Set<string>(enumTags);
  for (const row of customTags) {
    for (const part of splitTags(row.tag)) {
      allTags.add(part);
    }
  }
  return Array.from(allTags).sort();
}

export type AdminCatalogAttributeItem = {
  name: string;
  count: number;
};

export type AdminCatalogOverview = {
  products: { id: string; name: string }[];
  brands: AdminCatalogAttributeItem[];
  types: AdminCatalogAttributeItem[];
  calibers: AdminCatalogAttributeItem[];
  categories: AdminCatalogAttributeItem[];
  tags: AdminCatalogAttributeItem[];
};

// Single-roundtrip admin metadata loader (eliminates 6 separate auth + query requests)
export async function getAdminCatalogOverview(): Promise<AdminCatalogOverview> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const [products, brands, types, calibers, categories, taggedProducts] = await Promise.all([
    prisma.product.findMany({
      where: { removedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.brand.findMany({
      select: { name: true, _count: { select: { products: { where: { removedAt: null } } } } },
      orderBy: { name: "asc" },
    }),
    prisma.type.findMany({
      select: { name: true, _count: { select: { products: { where: { removedAt: null } } } } },
      orderBy: { name: "asc" },
    }),
    prisma.caliber.findMany({
      select: { name: true, _count: { select: { products: { where: { removedAt: null } } } } },
      orderBy: { name: "asc" },
    }),
    prisma.category.findMany({
      select: { name: true, _count: { select: { products: { where: { removedAt: null } } } } },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { removedAt: null, tag: { not: null } },
      select: { tag: true },
    }),
  ]);

  const tagCounts = new Map<string, number>([
    ["NEW", 0],
    ["TOP_SELLER", 0],
    ["FEATURED", 0],
  ]);
  for (const row of taggedProducts) {
    const uniqueForProduct = new Set(splitTags(row.tag));
    for (const tag of uniqueForProduct) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  return {
    products,
    brands: brands.map((b) => ({ name: b.name, count: b._count.products })),
    types: types.map((t) => ({ name: t.name, count: t._count.products })),
    calibers: calibers.map((c) => ({ name: c.name, count: c._count.products })),
    categories: categories.map((c) => ({ name: c.name, count: c._count.products })),
    tags: Array.from(tagCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// Add a new tag (admin-only)
export async function addNewTagAction(tagName: string, bypassDuplicate: boolean = false) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const normalizedTag = tagName.trim().toUpperCase().replace(/\s+/g, "_");
  
  if (!normalizedTag) {
    throw new Error("Tag name cannot be empty");
  }

  if (!/^[A-Z0-9_]+$/.test(normalizedTag)) {
    throw new Error("Tag can only contain letters, numbers, and underscores");
  }

  if (!bypassDuplicate) {
    const existingTagsResult = await prisma.product.findMany({
      where: { removedAt: null, tag: { not: null } },
      select: { tag: true },
    });

    const existingParts = new Set<string>();
    for (const row of existingTagsResult) {
      for (const part of splitTags(row.tag)) {
        existingParts.add(part);
      }
    }

    const matchingTag = Array.from(existingParts).find(
      (t) => t.toLowerCase() === normalizedTag.toLowerCase() || t.toLowerCase() === tagName.trim().toLowerCase()
    );
    if (matchingTag) {
      throw new Error(`Tag "${matchingTag}" already exists.`);
    }

    const defaults = ["NEW", "TOP_SELLER", "FEATURED"];
    if (defaults.some((d) => d.toLowerCase() === normalizedTag.toLowerCase())) {
      throw new Error(`Tag "${normalizedTag}" already exists as a default option.`);
    }
  }

  return normalizedTag;
}

// Create a product (admin-only)
export async function createProductAction(formData: FormData) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    throw new Error("Unauthorized");
  }

  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) {
    throw new Error("Forbidden");
  }

  const name = (formData.get("name") as string | null)?.trim() || "";
  const description = (formData.get("description") as string | null)?.trim() || "";
  const priceStr = (formData.get("price") as string | null)?.trim() || "";
  const quantityStr = (formData.get("quantity") as string | null)?.trim() || "";
  const licenseRequiredStr = (formData.get("licenseRequired") as string | null) || null;
  const tag = ((formData.get("tag") as string | null)?.trim() || "") || null;
  const brandName = (formData.get("brandName") as string | null)?.trim() || "";
  const rawTypeName = (formData.get("typeName") as string | null)?.trim() || "";
  const typeName = rawTypeName ? formatTypeName(rawTypeName) : "";
  const caliberName = (formData.get("caliberName") as string | null)?.trim() || "";
  const categoryName = (formData.get("categoryName") as string | null)?.trim() || "";
  const photoFiles = formData.getAll("photos") as unknown as File[];
  const relatedProductIds = (formData.get("relatedProductIds") as string) ?? undefined;

  if (!name || !description || !priceStr || !quantityStr || !brandName || !typeName || !caliberName || !categoryName) {
    throw new Error("All fields except image are required");
  }

  const price = Number(priceStr);
  const quantity = Number(quantityStr);
  if (!Number.isFinite(price) || price < 0) throw new Error("Invalid price");
  if (!Number.isInteger(quantity) || quantity < 0) throw new Error("Invalid quantity");

  // Find or create Brand, Type, Caliber, and Category in parallel
  const [brand, type, caliber, category] = await Promise.all([
    prisma.brand.upsert({
      where: { name: brandName },
      update: {},
      create: { name: brandName },
    }),
    prisma.type.upsert({
      where: { name: typeName },
      update: {},
      create: { name: typeName },
    }),
    prisma.caliber.upsert({
      where: { name: caliberName },
      update: {},
      create: { name: caliberName },
    }),
    prisma.category.upsert({
      where: { name: categoryName },
      update: {},
      create: { name: categoryName },
    }),
  ]);

  type CreateData = {
    name: string;
    description: string;
    price: number;
    quantity: number;
    licenseRequired: boolean;
    tag?: string;
    brands: { connect: Array<{ id: string }> };
    types: { connect: Array<{ id: string }> };
    calibers: { connect: Array<{ id: string }> };
    categories: { connect: Array<{ id: string }> };
    relatedProducts?: { connect: Array<{ id: string }> };
    photos?: { create: Array<{ url: string; alt?: string | null; isPrimary: boolean; position: number }> };
  };

  const createData: CreateData = {
    name,
    description,
    price,
    quantity,
    licenseRequired: licenseRequiredStr === "on" || licenseRequiredStr === "true" ? true : false,
    tag: tag || undefined,
    brands: { connect: [{ id: brand.id }] },
    types: { connect: [{ id: type.id }] },
    calibers: { connect: [{ id: caliber.id }] },
    categories: { connect: [{ id: category.id }] },
  };

  if (relatedProductIds) {
    const ids = relatedProductIds.split(",").filter(Boolean);
    if (ids.length > 0) {
      createData.relatedProducts = {
        connect: ids.map(id => ({ id })),
      };
    }
  }

  // Upload multiple images in parallel
  const photoMetaStr = formData.get("photoMeta") as string | null;
  let photosToCreate: Array<{ url: string; alt?: string | null; isPrimary: boolean; position: number }> = [];
  
  if (photoMetaStr) {
    type PhotoMetaItem = {
      tempIndex: number;
      isPrimary: boolean;
      position: number;
    };
    let photoMeta: PhotoMetaItem[] = [];
    try {
      photoMeta = JSON.parse(photoMetaStr);
    } catch (e) {
      console.error("Failed to parse photoMeta in create action", e);
    }

    const uploaded = await Promise.all(
      photoMeta.map(async (item) => {
        const file = photoFiles[item.tempIndex];
        if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
          const publicUrl = await uploadImage(file, item.tempIndex);
          return {
            url: publicUrl,
            alt: `${name} ${item.position + 1}`,
            isPrimary: item.isPrimary,
            position: item.position,
          };
        }
        return null;
      })
    );
    photosToCreate = uploaded.filter((p): p is NonNullable<typeof p> => p !== null);
  } else {
    const validFiles = photoFiles
      .map((file, i) => ({ file, i }))
      .filter(({ file }) => file && typeof file === "object" && "arrayBuffer" in file && file.size > 0);

    photosToCreate = await Promise.all(
      validFiles.map(async ({ file, i }) => {
        const publicUrl = await uploadImage(file, i);
        return {
          url: publicUrl,
          alt: `${name} ${i + 1}`,
          isPrimary: i === 0,
          position: i,
        };
      })
    );
  }

  if (photosToCreate.length > 0) {
    await prisma.product.create({
      data: {
        ...createData,
        photos: { create: photosToCreate },
      },
    });
  } else {
    await prisma.product.create({ data: createData });
  }

  revalidateCatalogCaches();
}

export async function addNewTypeAction(typeName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = formatTypeName(typeName);
  if (!name) throw new Error("Type name cannot be empty");

  const type = await prisma.type.upsert({
    where: { name },
    update: {},
    create: { name },
  });
  revalidateCatalogCaches();
  return type.name;
}

export async function editTypeAction(oldName: string, newName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const oldN = oldName.trim();
  const newN = formatTypeName(newName);
  if (!newN) throw new Error("New type name cannot be empty");

  await prisma.type.update({
    where: { name: oldN },
    data: { name: newN },
  });
  revalidateCatalogCaches();
}

export async function deleteTypeAction(typeName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = typeName.trim();
  await prisma.type.deleteMany({
    where: { name },
  });
  revalidateCatalogCaches();
}

export async function editTagAction(oldName: string, newName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const oldN = oldName.trim();
  const newN = newName.trim().toUpperCase().replace(/\s+/g, "_");
  if (!newN) throw new Error("New tag name cannot be empty");

  const products = await prisma.product.findMany({
    where: { removedAt: null, tag: { contains: oldN, mode: "insensitive" } },
    select: { id: true, tag: true },
  });

  await Promise.all(
    products.map((p) => {
      const parts = splitTags(p.tag);
      const hasOld = parts.some((t) => t.toLowerCase() === oldN.toLowerCase());
      if (!hasOld) return Promise.resolve();
      const updated = Array.from(
        new Set(parts.map((t) => (t.toLowerCase() === oldN.toLowerCase() ? newN : t)))
      );
      return prisma.product.update({
        where: { id: p.id },
        data: { tag: updated.length > 0 ? updated.join(", ") : null },
      });
    })
  );
  revalidateCatalogCaches();
}

export async function deleteTagAction(tagName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = tagName.trim();
  const products = await prisma.product.findMany({
    where: { removedAt: null, tag: { contains: name, mode: "insensitive" } },
    select: { id: true, tag: true },
  });

  await Promise.all(
    products.map((p) => {
      const parts = splitTags(p.tag);
      const remaining = parts.filter((t) => t.toLowerCase() !== name.toLowerCase());
      if (remaining.length === parts.length) return Promise.resolve();
      return prisma.product.update({
        where: { id: p.id },
        data: { tag: remaining.length > 0 ? remaining.join(", ") : null },
      });
    })
  );
  revalidateCatalogCaches();
}

export async function addNewBrandAction(brandName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = brandName.trim();
  if (!name) throw new Error("Brand name cannot be empty");

  const brand = await prisma.brand.upsert({
    where: { name },
    update: {},
    create: { name },
  });
  revalidateCatalogCaches();
  return brand.name;
}

export async function editBrandAction(oldName: string, newName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const oldN = oldName.trim();
  const newN = newName.trim();
  if (!newN) throw new Error("New brand name cannot be empty");

  await prisma.brand.update({
    where: { name: oldN },
    data: { name: newN },
  });
  revalidateCatalogCaches();
}

export async function deleteBrandAction(brandName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = brandName.trim();
  await prisma.brand.deleteMany({
    where: { name },
  });
  revalidateCatalogCaches();
}

export async function addNewCaliberAction(caliberName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = caliberName.trim();
  if (!name) throw new Error("Caliber name cannot be empty");

  const caliber = await prisma.caliber.upsert({
    where: { name },
    update: {},
    create: { name },
  });
  revalidateCatalogCaches();
  return caliber.name;
}

export async function editCaliberAction(oldName: string, newName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const oldN = oldName.trim();
  const newN = newName.trim();
  if (!newN) throw new Error("New caliber name cannot be empty");

  await prisma.caliber.update({
    where: { name: oldN },
    data: { name: newN },
  });
  revalidateCatalogCaches();
}

export async function deleteCaliberAction(caliberName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = caliberName.trim();
  await prisma.caliber.deleteMany({
    where: { name },
  });
  revalidateCatalogCaches();
}

export async function addNewCategoryAction(categoryName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = categoryName.trim();
  if (!name) throw new Error("Category name cannot be empty");

  const category = await prisma.category.upsert({
    where: { name },
    update: {},
    create: { name },
  });
  revalidateCatalogCaches();
  return category.name;
}

export async function editCategoryAction(oldName: string, newName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const oldN = oldName.trim();
  const newN = newName.trim();
  if (!newN) throw new Error("New category name cannot be empty");

  await prisma.category.update({
    where: { name: oldN },
    data: { name: newN },
  });
  revalidateCatalogCaches();
}

export async function deleteCategoryAction(categoryName: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Unauthorized");
  const userIsAdmin = await isAdmin(session.user.email);
  if (!userIsAdmin) throw new Error("Forbidden");

  const name = categoryName.trim();
  await prisma.category.deleteMany({
    where: { name },
  });
  revalidateCatalogCaches();
}


