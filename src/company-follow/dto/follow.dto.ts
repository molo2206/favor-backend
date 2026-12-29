import { IsBoolean, IsOptional } from 'class-validator';

/** Corps de PATCH .../follow/mute : si `muted` absent → bascule l'état. */
export class MuteDto {
  @IsOptional()
  @IsBoolean()
  muted?: boolean;
}
