import { MigrationInterface, QueryRunner } from 'typeorm';

/** Accounts are now looked up by the lowercase email, so stored ones must match. */
export class LowercaseUserEmails1798402220317 implements MigrationInterface {
  name = 'LowercaseUserEmails1798402220317';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const shared = (await queryRunner.query(
      `SELECT lower("email") FROM "users" GROUP BY lower("email") HAVING count(*) > 1`,
    )) as unknown[];
    if (shared.length > 0) {
      // Which account to keep is not a choice that a migration can make.
      throw new Error(
        `${shared.length} email(s) belong to more than one account, differing only in case. ` +
          'Keep one account for each and run the migrations again. To list them: ' +
          'SELECT lower(email), array_agg(id) FROM users GROUP BY lower(email) HAVING count(*) > 1',
      );
    }

    await queryRunner.query(
      `UPDATE "users" SET "email" = lower("email") WHERE "email" <> lower("email")`,
    );
  }

  public async down(): Promise<void> {
    // The original case is not kept, and lowercase emails are valid without this
    // migration too.
  }
}
