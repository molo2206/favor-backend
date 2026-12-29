import { IsString, IsNotEmpty, IsEmail, IsOptional, IsIn } from 'class-validator';

export class GoogleLoginDto {
  @IsEmail()
  email: string;

  @IsNotEmpty()
  fullName: string;

  @IsOptional()
  @IsString()
  image?: string;

  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsIn(['ios', 'android', 'mobile', 'web', 'admin', 'group', 'driver', 'seller'], {
    message: 'La plateforme doit être ios, android, web, admin ou group',
  })
  platform?: 'ios' | 'android' | 'mobile' | 'web' | 'admin' | 'group' | 'driver' | 'seller';

  @IsOptional()
  @IsString()
  provider?: string;

  /** 🛡️ Jeton Google signé (GoogleSignIn idToken) — vérifié par le serveur */
  @IsOptional()
  @IsString()
  idToken?: string;
}
