import { IsNumber, IsOptional, Max, Min } from 'class-validator';

export class FixDto {
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100000) accuracy?: number;
}
