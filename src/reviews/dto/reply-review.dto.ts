import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReplyReviewDto {
  @IsString()
  @IsNotEmpty({ message: 'La réponse ne peut pas être vide.' })
  @MaxLength(2000, { message: 'La réponse ne peut dépasser 2000 caractères.' })
  message: string;
}
