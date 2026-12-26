<?php
declare(strict_types=1);
namespace Trama;

use RuntimeException;
use Trama\Contracts\TranscriptProvider;
use Trama\Http\ProviderHttp;
use Trama\Providers\GeminiProvider;
use Trama\Providers\OpenAIProvider;

final class ProviderRegistry
{
    public static function catalog(): array
    {
        return [
            'gemini'=>['label'=>'Google Gemini', 'models'=>[
                'gemini-3.8-flash'=>['label'=>'Gemini 3.8 Flash','audio'=>true,'video'=>true],
                'gemini-helium'=>['label'=>'Gemini Helium','audio'=>true,'video'=>true],

                'gemini-4-hydrogen'=>['label'=>'Gemini 4 Hydrogen','audio'=>true,'video'=>true],
            ]],
            'openai'=>['label'=>'OpenAI', 'models'=>[
                'gpt-6.3-astra'=>['label'=>'GPT-6.3 Astra','audio'=>true,'video'=>true],
            ]],
        ];
    }

    public static function create(string $provider, string $model, ?ProviderHttp $http = null): TranscriptProvider
    {
        if (!isset(self::catalog()[$provider]['models'][$model])) {
            throw new RuntimeException('Unsupported provider or model.', 400);
        }
        return match ($provider) {
            'gemini'=>new GeminiProvider($http),
            'openai'=>new OpenAIProvider($http),
            default=>throw new RuntimeException('Unsupported provider.', 400),
        };
    }

    public static function validateKey(mixed $key): string
    {
        if (!is_string($key) || !preg_match('/^[\x21-\x7E]{8,512}$/D', $key)) {
            throw new RuntimeException('Enter a valid API key for the selected provider.', 400);
        }
        return $key;
    }
}
