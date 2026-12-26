-- CreateTable
CREATE TABLE "BaileysAuth" (
    "businessId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BaileysAuth_pkey" PRIMARY KEY ("businessId","key")
);
