/**
 * Reading the bytes of music files, for their tags.
 */
Continua.TagsBytes = (() => {

    "use strict";

    // The ID3v1 genres, by number, for ID3v2 genres such as "(17)" and MP4's gnre.
    const GENRES =
        ("Blues,Classic Rock,Country,Dance,Disco,Funk,Grunge,Hip-Hop,Jazz,Metal,New Age," +
            "Oldies,Other,Pop,R&B,Rap,Reggae,Rock,Techno,Industrial,Alternative,Ska,Death Metal," +
            "Pranks,Soundtrack,Euro-Techno,Ambient,Trip-Hop,Vocal,Jazz+Funk,Fusion,Trance," +
            "Classical,Instrumental,Acid,House,Game,Sound Clip,Gospel,Noise,Alternative Rock," +
            "Bass,Soul,Punk,Space,Meditative,Instrumental Pop,Instrumental Rock,Ethnic,Gothic," +
            "Darkwave,Techno-Industrial,Electronic,Pop-Folk,Eurodance,Dream,Southern Rock,Comedy," +
            "Cult,Gangsta,Top 40,Christian Rap,Pop/Funk,Jungle,Native American,Cabaret,New Wave," +
            "Psychedelic,Rave,Showtunes,Trailer,Lo-Fi,Tribal,Acid Punk,Acid Jazz,Polka,Retro," +
            "Musical,Rock & Roll,Hard Rock").split(",");

    const readBytes = async (file, start, length) =>
        new Uint8Array(await file.slice(start, start + length).arrayBuffer());

    const latin1 = (bytes) => {

        let text = "";

        for (let i = 0; i < bytes.length; i++) {
            text += String.fromCharCode(bytes[i]);
        }

        return text;
    };

    const utf8 = new TextDecoder("utf-8");

    const cleanText = (text) => (text || "").replace(/\0+$/g, "").replace(/\0/g, " / ").trim();

    const readUint32 = (bytes, offset) =>
        ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;

    return {
        GENRES,
        readBytes,
        latin1,
        utf8,
        cleanText,
        readUint32
    };
})();
