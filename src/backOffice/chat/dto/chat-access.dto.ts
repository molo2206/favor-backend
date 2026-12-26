// src/backOffice/chat/dto/chat-access.dto.ts
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ChatAccessPartyType } from '../enums/chat.enums';

export class CreateChatAccessRuleDto {
  /** Côté de votre entreprise : un employé (userId), un service (departmentId) ou votre entreprise */
  @IsEnum(ChatAccessPartyType)
  subjectType: ChatAccessPartyType;

  /** userId, departmentId ou companyId. Avec COMPANY, laisser vide = votre entreprise active */
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  /** L'autre côté : un employé, un service ou une entreprise (la vôtre ou une autre) */
  @IsEnum(ChatAccessPartyType)
  targetType: ChatAccessPartyType;

  /** Un seul côté (employé, service ou entreprise) */
  @ValidateIf((o) => !o.targetIds?.length)
  @IsUUID()
  targetId?: string;

  /** 👥 Plusieurs à la fois (même type) : un accès est créé pour chacun */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  targetIds?: string[];

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class ListChatAccessRulesQueryDto {
  /** true (défaut) = seulement les accès valides */
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === '' ? undefined : value === true || value === 'true' || value === '1',
  )
  @IsBoolean()
  activeOnly?: boolean;

  /** Règles qui concernent cet employé */
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsEnum(ChatAccessPartyType)
  type?: ChatAccessPartyType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ChatAccessOptionsQueryDto {
  @IsEnum(ChatAccessPartyType)
  type: ChatAccessPartyType;

  /** Pour USER et DEPARTMENT : l'entreprise (défaut : la vôtre) */
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class RevokeChatAccessRuleDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
