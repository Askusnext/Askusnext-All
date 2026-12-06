import { MigrationInterface, QueryRunner } from "typeorm";

export class AddTeamChat1797700000000 implements MigrationInterface {
    name = 'AddTeamChat1797700000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "solutions"."chat_conversations" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "kind" character varying NOT NULL DEFAULT 'direct', "title" character varying(120), "created_by_id" uuid NOT NULL, "direct_key" character varying(80), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "last_message_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_chat_conversations" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_chat_conversations_direct_key" ON "solutions"."chat_conversations" ("direct_key") `);
        await queryRunner.query(`CREATE INDEX "IDX_chat_conversations_last_message_at" ON "solutions"."chat_conversations" ("last_message_at") `);
        await queryRunner.query(`CREATE TABLE "solutions"."chat_members" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "conversation_id" uuid NOT NULL, "user_id" uuid NOT NULL, "role" character varying NOT NULL DEFAULT 'member', "joined_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "last_read_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_chat_members" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_chat_members_conversation_user" ON "solutions"."chat_members" ("conversation_id", "user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_chat_members_user" ON "solutions"."chat_members" ("user_id") `);
        await queryRunner.query(`CREATE TABLE "solutions"."chat_messages" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "conversation_id" uuid NOT NULL, "sender_id" uuid, "sender_name" character varying(200) NOT NULL DEFAULT '', "kind" character varying NOT NULL DEFAULT 'text', "body" text, "attachment" jsonb, "meta" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_chat_messages" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_chat_messages_conversation_created" ON "solutions"."chat_messages" ("conversation_id", "created_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "solutions"."IDX_chat_messages_conversation_created"`);
        await queryRunner.query(`DROP TABLE "solutions"."chat_messages"`);
        await queryRunner.query(`DROP INDEX "solutions"."IDX_chat_members_user"`);
        await queryRunner.query(`DROP INDEX "solutions"."IDX_chat_members_conversation_user"`);
        await queryRunner.query(`DROP TABLE "solutions"."chat_members"`);
        await queryRunner.query(`DROP INDEX "solutions"."IDX_chat_conversations_last_message_at"`);
        await queryRunner.query(`DROP INDEX "solutions"."IDX_chat_conversations_direct_key"`);
        await queryRunner.query(`DROP TABLE "solutions"."chat_conversations"`);
    }

}
