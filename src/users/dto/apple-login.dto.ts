import { IsString, IsOptional, IsEmail, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';

export class AppleLoginDto {
  @IsString()
  appleUserId: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }) => (value === '' ? undefined : value))
  fullName?: string;

  @IsOptional()
  @IsEmail()
  @Transform(({ value }) => (value === '' ? undefined : value))
  email?: string;

  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsIn(['ios', 'android', 'mobile', 'web', 'admin', 'group', 'driver', 'seller'], {
    message: 'La plateforme doit être ios, android, web, admin ou group',
  })
  platform?: 'ios' | 'android' | 'mobile' | 'web' | 'admin' | 'group' | 'driver' | 'seller';

  /** 🛡️ Jeton Apple signé (identityToken de Sign in with Apple) — vérifié par le serveur */
  @IsOptional()
  @IsString()
  identityToken?: string;
}
