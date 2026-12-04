import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const categoryNames = ["مطاعم", "صيدليات", "سوبر ماركت", "السوق", "مشروبات", "طلبات أخرى"];
  const categoryIds = new Map<string, string>();
  for (const name of categoryNames) {
    const category = await prisma.category.upsert({ where: { name }, update: { active: true }, create: { name } });
    categoryIds.set(name, category.id);
  }

  const oldCategories = await prisma.category.findMany({ where: { name: { in: ["وجبات", "سندوتشات", "حلويات"] } }, select: { id: true, name: true } });
  for (const category of oldCategories) {
    const destination = category.name === "حلويات" ? "طلبات أخرى" : "مطاعم";
    await prisma.product.updateMany({ where: { categoryId: category.id }, data: { categoryId: categoryIds.get(destination)! } });
    await prisma.category.update({ where: { id: category.id }, data: { active: false } });
  }

  const products = [
    { sku: "DEMO-001", name: "برجر", category: "مطاعم", description: "اختيارك من المطاعم", price: "165.00", stock: 12 },
    { sku: "DEMO-002", name: "بيتزا", category: "مطاعم", description: "اختيارك من المطاعم", price: "195.00", stock: 10 },
    { sku: "DEMO-003", name: "عصير", category: "مشروبات", description: "عصير طازج", price: "55.00", stock: 20 },
    { sku: "DEMO-004", name: "مشروب غازي", category: "مشروبات", description: "مشروب بارد", price: "35.00", stock: 20 },
    { sku: "DEMO-005", name: "مياه", category: "سوبر ماركت", description: "مياه للشرب", price: "15.00", stock: 30 },
    { sku: "DEMO-006", name: "قهوة", category: "مشروبات", description: "قهوة ساخنة", price: "45.00", stock: 15 }
  ];

  for (const product of products) {
    const { category, ...data } = product;
    await prisma.product.upsert({
      where: { sku: product.sku },
      update: { ...data, categoryId: categoryIds.get(category)! },
      create: { ...data, categoryId: categoryIds.get(category)! }
    });
  }
}

main()
  .finally(async () => prisma.$disconnect())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
