ALTER TABLE "Product" ALTER COLUMN "price" DROP NOT NULL;
ALTER TABLE "Product" ADD CONSTRAINT "Product_online_sale_requires_price"
    CHECK (NOT "isPurchasable" OR "price" IS NOT NULL);

ALTER TABLE "SupportTicket"
    ADD COLUMN "quoteDetails" JSONB,
    ADD COLUMN "replyEmailSentAt" TIMESTAMP(3);
