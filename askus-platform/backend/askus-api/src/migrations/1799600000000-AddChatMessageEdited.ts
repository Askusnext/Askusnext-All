import { MigrationInterface, QueryRunner } from "typeorm";

export class AddChatMessageEdited1799600000000 implements MigrationInterface {
    name = 'AddChatMessageEdited1799600000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "solutions"."chat_messages" ADD "edited_at" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "solutions"."chat_messages" DROP COLUMN "edited_at"`);
    }
}
