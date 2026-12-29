// src/backOffice/chat/dto/chat-report.dto.ts
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ChatReportDecision, ChatReportReason, ChatReportStatus } from '../enums/chat.enums';

const toBool = ({ value }: { value: any }) =>
  value === true || value === 'true' || value === '1' || value === 1;

/** Employé : signaler un message */
export class CreateChatReportDto {
  @IsEnum(ChatReportReason, { message: 'Motif de signalement invalide' })
  reason: ChatReportReason;

  /** Obligatoire si le motif est OTHER */
  @ValidateIf((o) => o.reason === ChatReportReason.OTHER || o.details !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'Précisez le motif du signalement' })
  @MaxLength(1000)
  details?: string;
}

/** Service de traitement : liste des signalements (regroupés par message) */
export class ListChatReportsQueryDto {
  @IsOptional()
  @IsIn([...Object.values(ChatReportStatus), 'ALL'])
  status?: ChatReportStatus | 'ALL';

  @IsOptional()
  @IsEnum(ChatReportReason)
  reason?: ChatReportReason;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsUUID()
  reportedUserId?: string;

  @IsOptional()
  @IsUUID()
  reporterId?: string;

  @IsOptional()
  @IsUUID()
  conversationId?: string;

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

/** Service de traitement : décision sur un message signalé (appliquée à tous ses signalements en attente) */
export class DecideChatReportDto {
  @IsEnum(ChatReportDecision, { message: 'Décision invalide' })
  decision: ChatReportDecision;

  @IsString()
  @IsNotEmpty({ message: 'La note de décision est obligatoire' })
  @MaxLength(2000)
  note: string;

  /** Avec WARN ou SUSPEND : masquer aussi le message pour tous */
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  hideMessage?: boolean;

  /** Obligatoire avec SUSPEND : durée en jours (1 à 90) */
  @ValidateIf((o) => o.decision === ChatReportDecision.SUSPEND)
  @Type(() => Number)
  @IsInt({ message: 'Indiquez la durée de la suspension en jours' })
  @Min(1)
  @Max(90)
  suspensionDays?: number;
}

export class ListChatSuspensionsQueryDto {
  /** true (défaut) = seulement les suspensions en cours */
  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null || value === '' ? undefined : toBool({ value })))
  @IsBoolean()
  activeOnly?: boolean;

  @IsOptional()
  @IsUUID()
  userId?: string;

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

export class LiftChatSuspensionDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
