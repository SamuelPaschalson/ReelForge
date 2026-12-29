// Authorization token that must have been created previously. See : https://developer.spotify.com/documentation/web-api/concepts/authorization
const token =
  'BQAtKGVc7COvnhfh5qq65hRSQ9DJKJji1pwdO1NEvB2pJU_zcaY8IWN4W6dTS25KNDe6VfssMiYW665pl29rcvAHLdHbMYgfmRcC4FOs7jClFTD9pzqVbBaXuVY7CNcM28M1o2s0I38xdAF7ABz3rNPdLlvcxByDeuYob7vH9kjSTckzPfk32lbSpv6MU6a71hBzPRDW7zq3KQ0wUmd_smqgFvFGR-hi-hU8byiTf9XxB6_1XR74JG3FE3xZEldxx25z6FMdFs_UX7uJHo5OFLSNV6VYfI80chufNBDFh4XSMcT6o5ZWPzLkyRoWFQ3Lzy8VeZ8A_0E-PXNWC-a_';
async function fetchWebApi(endpoint, method, body) {
  const res = await fetch(`https://api.spotify.com/${endpoint}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    method,
    body: JSON.stringify(body),
  });
  return await res.json();
}

async function getTopTracks() {
  // Endpoint reference : https://developer.spotify.com/documentation/web-api/reference/get-users-top-artists-and-tracks
  return (
    await fetchWebApi('v1/me/top/tracks?time_range=long_term&limit=5', 'GET')
  ).items;
}

const topTracks = await getTopTracks();
console.log(
  topTracks?.map(
    ({ name, artists }) =>
      `${name} by ${artists.map((artist) => artist.name).join(', ')}`,
  ),
);
