import directions from './directions.json';
import scriptLiuyuanju from './scripts/script_liuyuanju.json';
import scriptShiyuzhe from './scripts/script_shiyuzhe.json';
import scenesLiuyuan from './scenes_liuyuan.json';
import guideHost from './guides/guide_host.json';
import guideArtisan from './guides/guide_artisan.json';
import stationRecognition from './station_recognition.json';
import editmatchJuzhu from './editmatch/editmatch_juzhu.json';
import editmatchGongjiang from './editmatch/editmatch_gongjiang.json';
import ensembleLiuyuanju from './ensemble_liuyuanju.json';
import douyinSoloXu from './douyin/douyin_solo_xu.json';
import douyinEnsembleLiuyuanju from './douyin/douyin_ensemble_liuyuanju.json';
import quizGardenPersona from './quiz_garden_persona.json';
import batchAutoassign from './batch_autoassign.json';
import roleRecommend from './role_recommend.json';
import audioLibrary from './audio_library.json';
import assets from './assets.json';

export const data = {
  directions,
  scripts: {
    liuyuanju: scriptLiuyuanju,
    shiyuzhe: scriptShiyuzhe,
  },
  guides: {
    host: guideHost,
    artisan: guideArtisan,
  },
  scenesLiuyuan,
  stationRecognition,
  editmatches: {
    liuyuanju: editmatchJuzhu,
    shiyuzhe: editmatchGongjiang,
  },
  ensembleLiuyuanju,
  douyin: {
    soloXu: douyinSoloXu,
    ensembleLiuyuanju: douyinEnsembleLiuyuanju,
  },
  quizGardenPersona,
  batchAutoassign,
  roleRecommend,
  audioLibrary,
  assets,
} as const;
