# Egemen'in pitch bölümleri

`DEMO_SCRIPT.md` içindeki iki bölüm için taslak. Kelimeleri kendi ağzına göre değiştir.

## 0:30 - 1:15, problem (yaklaşık 45 saniye)

> Bronkoskop, akciğerin içini gösteren ince bir kamera. Doktorun ekranda gördüğü şey bu: hava yolunun küçük bir kısmı ve ileride ayrılan yollar.
>
> Şimdi şu iki görüntüye bakın. Biri sol akciğerden, biri sağ akciğerden. Hangisi hangisi?
>
> İşte problem bu. Hava yolları sürekli ikiye ayrılıyor ve hepsi birbirine benziyor. Nerede olduğunu karıştırmak, aynı dalı tekrar kontrol etmek ya da bir dalı tamamen atlamak çok kolay.
>
> Elinde harita olması da yetmiyor, önce haritada nerede olduğunu bilmen lazım. Biz de içinde gezebileceğiniz, kaybolabileceğiniz bir akciğer simülasyonu yaptık. Kaybolunca yapay zekaya soruyorsunuz: ben neredeyim?

Bunu söylerken aşağıdaki iki görüntüyü göster, sorudan sonra iki saniye bekle.
Cevap: soldaki görüntü sol akciğer (lingula), sağdaki görüntü sağ akciğer (orta lob).

| ![Sol akciğer, lingula](images/lookalike_lingula.jpg) | ![Sağ akciğer, orta lob](images/lookalike_rml.jpg) |
| --- | --- |

## 4:55, ekip (yaklaşık 10 saniye)

> Hava yolu modelimiz BronchSim projesinden geliyor. Andrea Jonas, Henry Guo ve Chris Le Castillo'ya teşekkür ederiz. Biz Ayşegül, Esra, Kayra ve Egemen. Sorularınızı alalım.

## Simülatörle ilgili soru gelirse

- **Bu gerçek bir akciğer mi?** Şekli gerçek bir BT taramasından geliyor. Renk ve ışık bizim.
- **Yapay zeka nerede olduğunu zaten biliyor mu?** Hayır. Sadece görüntüyü ve son hareketi alıyor. Gerçek konumu puanlama için ve yedek modda kullanıyoruz.
- **Yerini nasıl buluyor?** Önceden akciğerin içinden 9.150 etiketli görüntü aldık. Canlı görüntüyü bunlarla karşılaştırıyor.
- **Model eğittiniz mi?** Hayır. Hazır bir model olan DINOv2'yi sadece görüntüleri karşılaştırmak için kullanıyoruz.
- **Nereye bakacağını seçmesi işe yarıyor mu?** Son testte fark yok: rastgele de seçerek de 110'da 103 doğru. Sonradan yaptığımız daha büyük denemede bakmanın gerektiği 158 başlangıçta rastgele 87, seçerek 107 doğru. Ama ayrımların yakınında emin olup yanılması da arttı (3'e karşı 7). İki sonucu da söyle.
- **Neden bu kadar isabetli?** Karşılaştırdığımız görüntüler de canlı görüntü de aynı simülatörden geliyor. Gerçek videoda çok daha zor olur.
- **Kaç dal var?** 11. Daha küçükleri görünüyor ama içlerine girilemiyor.
- **Doktorlar bunu kullanabilir mi?** Hayır. Bu bir eğitim ve araştırma simülasyonu, klinik bir araç değil.
