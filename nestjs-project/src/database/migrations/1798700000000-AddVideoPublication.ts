import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVideoPublication1798700000000 implements MigrationInterface {
  name = 'AddVideoPublication1798700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."videos_visibility_enum" AS ENUM('public', 'unlisted')`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" ADD "description" text, ADD "category" character varying(30), ADD "visibility" "public"."videos_visibility_enum" NOT NULL DEFAULT 'public', ADD "published_at" TIMESTAMP WITH TIME ZONE, ADD "views" integer NOT NULL DEFAULT '0', ADD "custom_thumbnail_key" character varying(255)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e7c2d4fcfb0f3287dbc4a57197" ON "videos" ("published_at") `,
    );
    // Ready videos were already watchable by link: they stay so, and unlisted.
    await queryRunner.query(
      `UPDATE "videos" SET "visibility" = 'unlisted', "published_at" = "updated_at" WHERE "status" = 'ready'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e7c2d4fcfb0f3287dbc4a57197"`,
    );
    await queryRunner.query(
      `ALTER TABLE "videos" DROP COLUMN "custom_thumbnail_key", DROP COLUMN "views", DROP COLUMN "published_at", DROP COLUMN "visibility", DROP COLUMN "category", DROP COLUMN "description"`,
    );
    await queryRunner.query(`DROP TYPE "public"."videos_visibility_enum"`);
  }
}
