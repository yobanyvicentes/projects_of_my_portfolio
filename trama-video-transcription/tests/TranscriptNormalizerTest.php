<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/TranscriptNormalizer.php';
use Trama\TranscriptNormalizer;
function check(bool $condition,string $message):void{if(!$condition)throw new RuntimeException($message);}
$doc=TranscriptNormalizer::normalize(['detected_language'=>'en','duration_seconds'=>4,'video_context'=>['setting'=>'Room','topics'=>['Maps'],'key_actions'=>[['at_seconds'=>1.25,'description'=>'Points to map']]],'speakers'=>[['id'=>'SPEAKER_1','label'=>'Teacher']],'segments'=>[['id'=>'s1','speaker_id'=>'SPEAKER_1','start'=>1.2,'end'=>1.8,'text'=>'Hello.','jefferson_text'=>'°Hello.°','annotations'=>[['label'=>'quiet voice','category'=>'vocal']]]],'overlaps'=>[['start'=>1.4,'end'=>1.6,'speaker_ids'=>['SPEAKER_1']]]],['source_filename'=>'clip.mp4','mime_type'=>'video/mp4','file_size_bytes'=>1024,'language'=>'en','model'=>'gemini-test','pause_threshold_ms'=>500]);
check($doc['segments'][0]['jefferson_text']==='°Hello.°','Jefferson notation preserved');
check($doc['segments'][0]['annotations'][0]['category']==='vocal','Annotation category preserved');
check($doc['video_context']['key_actions'][0]['at_seconds']===1.25,'Visual timestamp normalized');
check($doc['model_overlaps'][0]['duration_ms']===200,'Overlap normalized');
check($doc['metadata']['source_filename']==='clip.mp4','Metadata normalized');
echo "TranscriptNormalizer tests passed\n";
$meta = ['source_filename'=>'clip.mp4','mime_type'=>'video/mp4','file_size_bytes'=>10,'language'=>'en','model'=>'test','pause_threshold_ms'=>500];
$doc = TranscriptNormalizer::normalize([
    'summary'=>' Fallback ', 'speakers'=>[['id'=>'s','label'=>' Teacher ','role'=>' ']],
    'segments'=>[
        ['start'=>'00:03.200','end'=>'00:02.000','text'=>' Later ','speaker_id'=>'s','annotations'=>[['label'=>' nod ','category'=>'NO_VERBAL'],'  note  ']],
        ['start'=>1,'end'=>1,'text'=>'First','speaker_id'=>'other','confidence'=>2],
        ['text'=>['invalid'],'annotations'=>'bad'],
    ],
    'video_context'=>['topics'=>[' maps ','',null], 'key_actions'=>[['at_seconds'=>4,'description'=>' points '],' waits ']],
    'overlaps'=>[['start'=>1,'end'=>1.05],['start'=>1,'end'=>1.2]],
], $meta);
check(count($doc['segments']) === 1 && $doc['segments'][0]['end'] === 1.0, 'Invalid times are not fabricated');
check($doc['segments'][0]['confidence'] === 1, 'Confidence clamped');
check(!isset($doc['speakers'][0]['role']), 'Empty role omitted');
check($doc['video_context']['setting'] === 'Fallback' && $doc['video_context']['topics'] === ['maps'], 'Context normalized');
check(count($doc['video_context']['key_actions']) === 1 && $doc['video_context']['key_actions'][0]['id'] === 'ctx-act-1', 'Untimed actions omitted');
check(count($doc['model_overlaps']) === 1 && $doc['model_overlaps'][0]['speaker_ids'] === [], 'No fabricated overlap speakers');
echo "Additional normalization tests passed\\n";
