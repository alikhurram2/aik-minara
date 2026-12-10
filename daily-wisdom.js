/**
 * Aik Minara Masjid - Daily Quran Ayah & Hadith
 * Rotates automatically each day (Asia/Karachi) with a compact display above prayer timings.
 */
(function () {
  'use strict';

  const DAILY_ITEMS = [
    {
      type: 'ayah',
      arabic: 'فَاذْكُرُونِي أَذْكُرْكُمْ وَاشْكُرُوا لِي وَلَا تَكْفُرُونِ',
      english: 'So remember Me; I will remember you. And be grateful to Me and do not deny Me.',
      ref: 'Surah Al-Baqarah 2:152'
    },
    {
      type: 'hadith',
      arabic: 'أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ أَدْوَمُهَا وَإِنْ قَلَّ',
      english: 'The most beloved of deeds to Allah are those that are most consistent, even if small.',
      ref: 'Sahih al-Bukhari 6464'
    },
    {
      type: 'ayah',
      arabic: 'إِنَّ الصَّلَاةَ تَنْهَىٰ عَنِ الْفَحْشَاءِ وَالْمُنكَرِ',
      english: 'Indeed, prayer prohibits immorality and wrongdoing.',
      ref: 'Surah Al-Ankabut 29:45'
    },
    {
      type: 'hadith',
      arabic: 'خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ',
      english: 'The best among you are those who learn the Quran and teach it.',
      ref: 'Sahih al-Bukhari 5027'
    },
    {
      type: 'ayah',
      arabic: 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ',
      english: 'Unquestionably, by the remembrance of Allah hearts are assured.',
      ref: 'Surah Ar-Ra\'d 13:28'
    },
    {
      type: 'hadith',
      arabic: 'مَنْ صَلَّى الْبَرْدَيْنِ دَخَلَ الْجَنَّةَ',
      english: 'Whoever prays the two cool prayers (Fajr and Asr) will enter Paradise.',
      ref: 'Sahih al-Bukhari 574'
    },
    {
      type: 'ayah',
      arabic: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا',
      english: 'For indeed, with hardship will be ease. Indeed, with hardship will be ease.',
      ref: 'Surah Ash-Sharh 94:5–6'
    },
    {
      type: 'hadith',
      arabic: 'الْكَلِمَةُ الطَّيِّبَةُ صَدَقَةٌ',
      english: 'A good word is charity.',
      ref: 'Sahih al-Bukhari 2989'
    },
    {
      type: 'ayah',
      arabic: 'وَاسْتَعِينُوا بِالصَّبْرِ وَالصَّلَاةِ',
      english: 'And seek help through patience and prayer.',
      ref: 'Surah Al-Baqarah 2:45'
    },
    {
      type: 'hadith',
      arabic: 'الطُّهُورُ شَطْرُ الإِيمَانِ',
      english: 'Cleanliness is half of faith.',
      ref: 'Sahih Muslim 223'
    },
    {
      type: 'ayah',
      arabic: 'لَا يُكَلِّفُ اللَّهُ نَفْسًا إِلَّا وُسْعَهَا',
      english: 'Allah does not burden a soul beyond that it can bear.',
      ref: 'Surah Al-Baqarah 2:286'
    },
    {
      type: 'hadith',
      arabic: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ',
      english: 'Actions are judged only by intentions.',
      ref: 'Sahih al-Bukhari 1'
    },
    {
      type: 'ayah',
      arabic: 'وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ',
      english: 'And whoever relies upon Allah — then He is sufficient for him.',
      ref: 'Surah At-Talaq 65:3'
    },
    {
      type: 'hadith',
      arabic: 'مَنْ دَلَّ عَلَى خَيْرٍ فَلَهُ مِثْلُ أَجْرِ فَاعِلِهِ',
      english: 'Whoever guides someone to goodness will have a reward like one who did it.',
      ref: 'Sahih Muslim 1893'
    },
    {
      type: 'ayah',
      arabic: 'لَا تَقْنَطُوا مِن رَّحْمَةِ اللَّهِ ۚ إِنَّ اللَّهَ يَغْفِرُ الذُّنُوبَ جَمِيعًا',
      english: 'Do not despair of the mercy of Allah. Indeed, Allah forgives all sins.',
      ref: 'Surah Az-Zumar 39:53'
    },
    {
      type: 'hadith',
      arabic: 'تَبَسُّمُكَ فِي وَجْهِ أَخِيكَ لَكَ صَدَقَةٌ',
      english: 'Your smiling in the face of your brother is charity.',
      ref: 'Jami\' at-Tirmidhi 1956'
    },
    {
      type: 'ayah',
      arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
      english: 'Sufficient for us is Allah, and He is the best Disposer of affairs.',
      ref: 'Surah Ali \'Imran 3:173'
    },
    {
      type: 'hadith',
      arabic: 'لَا يَرْحَمُ اللَّهُ مَنْ لَا يَرْحَمُ النَّاسَ',
      english: 'Allah will not be merciful to those who are not merciful to people.',
      ref: 'Sahih al-Bukhari 7376'
    },
    {
      type: 'ayah',
      arabic: 'رَّبِّ زِدْنِي عِلْمًا',
      english: 'My Lord, increase me in knowledge.',
      ref: 'Surah Taha 20:114'
    },
    {
      type: 'hadith',
      arabic: 'الدُّعَاءُ هُوَ الْعِبَادَةُ',
      english: 'Supplication (Du\'a) is worship.',
      ref: 'Jami\' at-Tirmidhi 3372'
    }
  ];

  function getDayIndex() {
    try {
      const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
      const [y, m, d] = ymd.split('-').map(Number);
      const dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
      return ((dayNumber % DAILY_ITEMS.length) + DAILY_ITEMS.length) % DAILY_ITEMS.length;
    } catch (e) {
      return Math.floor(Date.now() / 86400000) % DAILY_ITEMS.length;
    }
  }

  let currentIndex = getDayIndex();

  function render() {
    const badgeEl = document.getElementById('wisdomBadge');
    const refEl = document.getElementById('wisdomRef');
    const arabicEl = document.getElementById('wisdomArabic');
    const englishEl = document.getElementById('wisdomEnglish');
    if (!badgeEl || !refEl || !arabicEl || !englishEl) return;

    const item = DAILY_ITEMS[currentIndex];
    badgeEl.textContent = item.type === 'ayah' ? 'Daily Ayah' : 'Daily Hadith';
    badgeEl.className = 'wisdom-badge ' + (item.type === 'ayah' ? 'is-ayah' : 'is-hadith');
    refEl.textContent = item.ref;
    arabicEl.textContent = item.arabic;
    englishEl.textContent = item.english;
  }

  function init() {
    render();
    const nextBtn = document.getElementById('wisdomNextBtn');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        currentIndex = (currentIndex + 1) % DAILY_ITEMS.length;
        render();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
